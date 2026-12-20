//! Supervise one isolated Rust SDK worker per disposable `SmolVM` guest.
use std::{
    env,
    fs::File,
    io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        Once,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

/// Interrupt all active slots together and prevent subsequent starts.
static CANCELLED: AtomicBool = AtomicBool::new(false);
/// Each collector invocation runs in a single CLI process.
static LISTEN: Once = Once::new();

/// Require an operator-provided archive, never a tag or implicit pull.
fn image() -> Result<PathBuf, String> {
    let path = env::var_os("SCRYR_SMOLVM_IMAGE")
        .ok_or("set SCRYR_SMOLVM_IMAGE to the resolved archive")?;
    let path = PathBuf::from(path)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !path.is_file() {
        return Err("expected a local image archive".into());
    }
    Ok(path)
}

/// Verify once before cache lookup, including on a warm run.
pub(super) fn image_digest() -> Result<String, String> {
    let actual = super::archive_digest(&image()?)?;
    if env::var("SCRYR_SMOLVM_SHA256").as_deref() != Ok(actual.as_str()) {
        return Err("image does not match SCRYR_SMOLVM_SHA256".into());
    }
    LISTEN.call_once(|| {
        tokio::spawn(async {
            if tokio::signal::ctrl_c().await.is_ok() {
                CANCELLED.store(true, Ordering::Release);
            }
        });
    });
    recover(&state_dir()?).map_err(|e| format!("SmolVM recovery: {e}"))?;
    worker("prepare", &[image()?.to_str().ok_or("invalid image path")?])?;
    Ok(actual)
}

/// The operator must dedicate this short directory to this trial.
fn state_dir() -> Result<PathBuf, String> {
    PathBuf::from(
        env::var_os("SCRYR_SMOLVM_STATE").ok_or("set SCRYR_SMOLVM_STATE to a private directory")?,
    )
    .canonicalize()
    .map_err(|e| e.to_string())
}

/// Recover only trial-owned machines whose creating process has lost its file lock.
/// A locked temporary file is atomically renamed before the first engine command.
fn recover(state: &Path) -> io::Result<()> {
    for entry in std::fs::read_dir(state)? {
        let entry = entry?;
        let path = entry.path();
        let Some(name) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if path.extension().is_none_or(|ext| ext != "lease")
            || !name
                .strip_prefix("scryr-")
                .is_some_and(|id| id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit()))
            || !entry.file_type()?.is_file()
        {
            continue;
        }
        let lease = match File::open(&path) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        match lease.try_lock() {
            Ok(()) => (),
            Err(std::fs::TryLockError::WouldBlock) => continue,
            Err(std::fs::TryLockError::Error(e)) => return Err(e),
        }
        if !path.exists() {
            continue;
        }
        worker("cleanup", &[name]).map_err(io::Error::other)?;
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Isolate the SDK's SQLite library and bound blocking hypervisor calls.
fn worker(mode: &str, args: &[&str]) -> Result<(), String> {
    let state = state_dir()?;
    let binary = env::var_os("SCRYR_SMOLVM_WORKER")
        .ok_or("set SCRYR_SMOLVM_WORKER to the Rust SDK worker")?;
    let cleanup = mode == "cleanup";
    let deadline = Instant::now() + Duration::from_secs(if cleanup { 15 } else { 120 });
    let mut child = Command::new(
        PathBuf::from(binary)
            .canonicalize()
            .map_err(|e| e.to_string())?,
    )
    .current_dir(&state)
    .env("SMOLVM_DATA_DIR", &state)
    .env_remove("SMOLVM_BOOT_BINARY")
    .arg(mode)
    .args(args)
    .stdin(Stdio::null())
    .stdout(Stdio::from(io::stderr()))
    .spawn()
    .map_err(|e| e.to_string())?;
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return if status.success() {
                Ok(())
            } else {
                Err(format!("SmolVM SDK {mode} failed: {status}"))
            };
        }
        if Instant::now() >= deadline || (!cleanup && CANCELLED.load(Ordering::Acquire)) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("SmolVM SDK {mode} cancelled or timed out"));
        }
        thread::sleep(Duration::from_millis(5));
    }
}

/// Never expose the checkout, host runtime socket, credentials or external networking.
pub(super) fn execute(input: &Path, output: &Path, id: &str) -> Result<(), String> {
    let state = state_dir()?;
    let name = format!("scryr-{:016x}", rand::random::<u64>());
    let input = input.canonicalize().map_err(|e| e.to_string())?;
    let output = output.canonicalize().map_err(|e| e.to_string())?;
    let input = input.to_str().ok_or("invalid input path")?;
    let output = output.to_str().ok_or("invalid output path")?;
    if CANCELLED.load(Ordering::Acquire) {
        return Err("interrupted run".into());
    }
    let lease_path = state.join(format!("{name}.lease"));
    let temp = tempfile::NamedTempFile::new_in(&state).map_err(|e| e.to_string())?;
    temp.as_file().lock().map_err(|e| e.to_string())?;
    let _lease = temp
        .persist_noclobber(&lease_path)
        .map_err(|e| e.to_string())?;
    let result = worker("run", &[&name, id, input, output]);
    // A killed worker cannot finish its own cleanup. Keep the lease on failure.
    if result.is_err() {
        worker("cleanup", &[&name])?;
    }
    std::fs::remove_file(lease_path).map_err(|e| e.to_string())?;
    result
}
