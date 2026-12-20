//! Optional `SmolVM` CLI adapter for the pinned, trusted ARM64 trial.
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
    let version = Command::new("smolvm")
        .arg("--version")
        .output()
        .map_err(|e| format!("smolvm: {e}"))?;
    if !version.status.success() || version.stdout.trim_ascii() != b"smolvm 1.42.0" {
        return Err("this trial requires smolvm 1.42.0".into());
    }
    LISTEN.call_once(|| {
        tokio::spawn(async {
            if tokio::signal::ctrl_c().await.is_ok() {
                CANCELLED.store(true, Ordering::Release);
            }
        });
    });
    recover(&state_dir()?).map_err(|e| format!("SmolVM recovery: {e}"))?;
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
        let inventory = Command::new("smolvm")
            .current_dir(state)
            .arg("--state-dir")
            .arg(state)
            .args(["machine", "ls", "--json"])
            .output()?;
        if !inventory.status.success() {
            return Err(io::Error::other("cannot inspect machine inventory"));
        }
        let machines: Vec<serde_json::Value> = serde_json::from_slice(&inventory.stdout)?;
        if machines.iter().any(|vm| vm["name"] == name) {
            let vm = Machine {
                name: name.to_owned(),
                state: state.to_owned(),
                id: "recovery",
                deadline: Instant::now(),
            };
            let _ = vm.call("stop", &["--force"]);
            vm.call("delete", &["--force"]).map_err(io::Error::other)?;
        }
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Private engine inventory shared only by this trial's disposable machines.
struct Machine<'a> {
    /// Unique even for concurrent invocations of one node.
    name: String,
    /// Keep engine sockets in a short private path.
    state: PathBuf,
    /// Stable plan identity for measurements only.
    id: &'a str,
    /// Includes provisioning and execution.
    deadline: Instant,
}

impl Machine<'_> {
    /// Preserve live diagnostics and bound every subprocess, including cleanup.
    fn call(&self, phase: &str, args: &[&str]) -> Result<(), String> {
        let cleanup = matches!(phase, "stop" | "delete");
        let start = Instant::now();
        let deadline = if cleanup {
            start + Duration::from_secs(15)
        } else {
            self.deadline
        };
        let mut child = Command::new("smolvm")
            .current_dir(&self.state)
            .arg("--state-dir")
            .arg(&self.state)
            .args(["machine", phase, "--name", &self.name])
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::from(io::stderr()))
            .spawn()
            .map_err(|e| e.to_string())?;
        loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                super::event(
                    &serde_json::json!({"phase":phase,"id":self.id,"machine":self.name,"ms":start.elapsed().as_millis(),"status":status.code()}),
                );
                return if status.success() {
                    Ok(())
                } else {
                    Err(format!("SmolVM {phase} failed: {status}"))
                };
            }
            if Instant::now() >= deadline || (!cleanup && CANCELLED.load(Ordering::Acquire)) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("SmolVM {phase} cancelled or timed out"));
            }
            thread::sleep(Duration::from_millis(5));
        }
    }
}

/// Never expose the checkout, host runtime socket, credentials or external networking.
pub(super) fn execute(input: &Path, output: &Path, id: &str) -> Result<(), String> {
    let state = state_dir()?;
    let vm = Machine {
        name: format!("scryr-{:016x}", rand::random::<u64>()),
        state,
        id,
        deadline: Instant::now() + Duration::from_secs(120),
    };
    let input = input.canonicalize().map_err(|e| e.to_string())?;
    let output = output.canonicalize().map_err(|e| e.to_string())?;
    if input.to_string_lossy().contains(':')
        || output.to_string_lossy().contains(':')
        || CANCELLED.load(Ordering::Acquire)
    {
        return Err("invalid mount path or interrupted run".into());
    }
    let lease_path = vm.state.join(format!("{}.lease", vm.name));
    let temp = tempfile::NamedTempFile::new_in(&vm.state).map_err(|e| e.to_string())?;
    temp.as_file().lock().map_err(|e| e.to_string())?;
    let _lease = temp
        .persist_noclobber(&lease_path)
        .map_err(|e| e.to_string())?;
    let result = vm
        .call(
            "create",
            &[
                "--image",
                image()?.to_str().ok_or("invalid image path")?,
                "--cpus",
                "2",
                "--mem",
                "2048",
                "-v",
                &format!("{}:/inputs:ro", input.display()),
                "-v",
                &format!("{}:/outputs:rw", output.display()),
                "--",
                "sleep",
                "150",
            ],
        )
        .and_then(|()| vm.call("start", &[]))
        .and_then(|()| vm.call("exec", &["--", "python", "-I", "/opt/worker.py"]));
    let stopped = vm.call("stop", &["--force"]);
    let deleted = vm.call("delete", &["--force"]);
    if deleted.is_ok() {
        std::fs::remove_file(lease_path).map_err(|e| e.to_string())?;
    }
    result.and(stopped).and(deleted)
}
