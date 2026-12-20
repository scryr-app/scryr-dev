//! Execute the same trusted worker and artifact protocol in disposable `BoxLite` guests.
use super::{Execute, event};
use ::boxlite::{
    BoxCommand, BoxliteRuntime, LiteBox,
    runtime::options::{BoxOptions, BoxliteOptions, NetworkSpec, RootfsSpec, VolumeSpec},
};
use futures_util::{Stream, StreamExt};
use serde_json::json;
use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, Instant},
};
use tempfile::TempDir;
use tokio::runtime::Handle;

/// One CLI invocation owns its execution slots and a private runtime.
struct Executor {
    /// Shared by both scheduler threads.
    runtime: BoxliteRuntime,
    /// OCI layout extracted from the verified archive.
    layout: PathBuf,
}

/// Forward output as it arrives without accumulating unbounded logs.
async fn drain(mut stream: impl Stream<Item = String> + Unpin) {
    while let Some(chunk) = stream.next().await {
        eprint!("{chunk}");
    }
}

/// Return the job's process status independently of its `JUnit` status.
async fn worker(vm: &LiteBox, job: &str) -> Result<(), String> {
    let start = Instant::now();
    vm.start().await.map_err(|e| e.to_string())?;
    event(
        &json!({"phase":"start","id":job,"machine":vm.id().to_string(),"ms":start.elapsed().as_millis(),"status":0}),
    );
    let command = BoxCommand::new("/usr/local/bin/python")
        .args(["-I", "/opt/worker.py"])
        .env(
            "PATH",
            "/opt/mise/installs/node/26.15.0/bin:/usr/local/bin:/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin",
        )
        .env("HOME", "/root");
    let mut proc = vm.exec(command).await.map_err(|e| e.to_string())?;
    let stdout = proc.stdout().ok_or("No worker stdout")?;
    let stderr = proc.stderr().ok_or("No worker stderr")?;
    let (status, (), ()) = tokio::join!(proc.wait(), drain(stdout), drain(stderr));
    let code = status.map_err(|e| e.to_string())?.exit_code;
    if code != 0 {
        return Err(format!("{job}: BoxLite worker exited {code}"));
    }
    Ok(())
}

impl Executor {
    /// Share only the isolated staged inputs and the empty result directory.
    async fn execute(&self, input: &Path, output: &Path, job: &str) -> Result<(), String> {
        let mut source = VolumeSpec::bind_mount(input.display().to_string(), "/inputs");
        source.read_only = true;
        let options = BoxOptions {
            rootfs: RootfsSpec::RootfsPath(self.layout.display().to_string()),
            cpus: Some(2.0),
            memory_mib: Some(2048),
            network: NetworkSpec::Disabled,
            cmd: Some(vec!["/usr/bin/sleep".into(), "infinity".into()]),
            volumes: vec![
                source,
                VolumeSpec::bind_mount(output.display().to_string(), "/outputs"),
            ],
            ..BoxOptions::default()
        };
        let vm = self
            .runtime
            .create(options, None)
            .await
            .map_err(|e| e.to_string())?;
        let id = vm.id().to_string();
        let result = tokio::select! {
            result = tokio::time::timeout(Duration::from_secs(120),worker(&vm,job)) =>
                result.unwrap_or_else(|_| Err(format!("{job}: BoxLite timeout"))),
            _ = tokio::signal::ctrl_c() => Err(format!("{job}: interrupted")),
        };
        drop(vm);
        let start = Instant::now();
        self.runtime
            .remove(&id, true)
            .await
            .map_err(|e| format!("Removing {id}: {e}"))?;
        event(
            &json!({"phase":"delete","id":job,"machine":id,"ms":start.elapsed().as_millis(),"status":0}),
        );
        result
    }
}

/// Verify the exact same Docker save archive as the `SmolVM` experiment.
fn layout(home: &Path) -> Result<(PathBuf, String), String> {
    let path = PathBuf::from(env::var_os("SCRYR_BOXLITE_IMAGE").ok_or("Set SCRYR_BOXLITE_IMAGE")?);
    let digest = super::archive_digest(&path)?;
    if env::var("SCRYR_BOXLITE_SHA256").as_deref() != Ok(digest.as_str()) {
        return Err("BoxLite image does not match the pinned archive".into());
    }
    // BoxLite keys its extracted layers by both manifest digest and layout path.
    // Publish the verified layout atomically so a repeated run can reuse those layers.
    let target = home.join(format!("oci-{digest}"));
    if target.join("index.json").is_file() && target.join("oci-layout").is_file() {
        return Ok((target, digest));
    }
    let dir = TempDir::new_in(home).map_err(|e| e.to_string())?;
    let status = Command::new("tar")
        .arg("-xf")
        .arg(path)
        .arg("-C")
        .arg(dir.path())
        .args(["index.json", "oci-layout", "blobs"])
        .status()
        .map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("Cannot unpack the local OCI layout".into());
    }
    std::fs::rename(dir.path(), &target).map_err(|e| e.to_string())?;
    Ok((target, digest))
}

/// Drive asynchronous SDK calls on the CLI's runtime from scoped scheduler threads.
pub(super) fn run<T>(
    dispatch: impl FnOnce(&str, &Execute<'_>) -> Result<T, String>,
) -> Result<T, String> {
    let handle = Handle::current();
    let home = env::var_os("SCRYR_BOXLITE_STATE")
        .ok_or("Set SCRYR_BOXLITE_STATE to a dedicated runtime directory")?;
    let home = PathBuf::from(home)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let runtime = BoxliteRuntime::new(BoxliteOptions {
        home_dir: home.clone(),
        ..BoxliteOptions::default()
    })
    .map_err(|e| e.to_string())?;
    let (layout, digest) = layout(&home)?;
    let executor = Executor { runtime, layout };
    let result = dispatch(
        &format!("boxlite-0.17.1:{digest}"),
        &|input, output, job| handle.block_on(executor.execute(input, output, job)),
    );
    let inventory = handle.block_on(executor.runtime.list_info());
    handle
        .block_on(executor.runtime.shutdown(None))
        .map_err(|e| e.to_string())?;
    let count = inventory.map_err(|e| e.to_string())?.len();
    event(&json!({"phase":"inventory","boxes":count}));
    if count != 0 {
        return Err(format!("{count} boxes remain after the run"));
    }
    result
}
