//! Run a Forge task in a disposable Linux guest with only the staged workspace mounted.
use boxlite::{
    BoxCommand, BoxliteRuntime, LiteBox,
    runtime::options::{BoxOptions, BoxliteOptions, RootfsSpec, VolumeSpec},
};
use futures_util::{Stream, StreamExt};
use std::{env, path::Path, time::Duration};

/// Debian includes a shell, certificates and Git for mise's tool installers.
const IMAGE: &str = "ghcr.io/jdx/mise:2026.10.4-debian";

/// Keep guest output out of machine-readable CLI results and drain both pipes concurrently.
async fn drain(mut stream: impl Stream<Item = String> + Unpin) {
    while let Some(chunk) = stream.next().await {
        eprint!("{chunk}");
    }
}

/// Trust only the generated guest configuration. Pass the task as a positional argument.
async fn execute(vm: &LiteBox, task: &str, needs_node: bool) -> Result<(), String> {
    vm.start().await.map_err(|error| error.to_string())?;
    let command = BoxCommand::new("/bin/sh")
        .working_dir("/workspace")
        .env("HOME", "/root")
        .env("PATH", "/usr/local/bin:/usr/bin:/bin")
        .env("MISE_YES", "1")
        .args([
            "-ec",
            r#"
                if [ -z "$MISE_DATA_DIR" ] && [ -d /opt/mise/installs ]; then
                    export MISE_DATA_DIR=/opt/mise
                fi
                # Node's Linux binaries require libatomic on Debian slim.
                if [ "$2" = true ] && [ -f /etc/debian_version ] && ! dpkg-query -W libatomic1 >/dev/null 2>&1; then
                    apt-get update -qq
                    DEBIAN_FRONTEND=noninteractive apt-get install -yqq --no-install-recommends libatomic1
                fi
                mise trust ./mise.toml
                mise install
                exec mise run "$1"
            "#,
            "scryr-flow",
            task,
            if needs_node { "true" } else { "false" },
        ]);
    let mut process = vm.exec(command).await.map_err(|error| error.to_string())?;
    let stdout = process.stdout().ok_or("Missing BoxLite stdout")?;
    let stderr = process.stderr().ok_or("Missing BoxLite stderr")?;
    let (status, (), ()) = tokio::join!(process.wait(), drain(stdout), drain(stderr));
    let code = status.map_err(|error| error.to_string())?.exit_code;
    if code != 0 {
        return Err(format!("Forge task {task} exited with status {code}"));
    }
    Ok(())
}

/// Prefer a preloaded OCI layout when supplied, otherwise resolve the mise image.
fn rootfs() -> Result<RootfsSpec, String> {
    if let Some(path) = env::var_os("SCRYR_BOXLITE_LAYOUT") {
        let layout = Path::new(&path)
            .canonicalize()
            .map_err(|error| format!("SCRYR_BOXLITE_LAYOUT: {error}"))?;
        if !layout.join("index.json").is_file() || !layout.join("oci-layout").is_file() {
            return Err("SCRYR_BOXLITE_LAYOUT must point to an OCI image layout".into());
        }
        return Ok(RootfsSpec::RootfsPath(layout.display().to_string()));
    }
    Ok(RootfsSpec::Image(
        env::var("SCRYR_BOXLITE_IMAGE").unwrap_or_else(|_| IMAGE.into()),
    ))
}

/// Stop and remove the guest before the caller validates any produced files.
async fn run_guest(
    runtime: &BoxliteRuntime,
    options: BoxOptions,
    task: &str,
    needs_node: bool,
) -> Result<(), String> {
    let vm = runtime
        .create(options, None)
        .await
        .map_err(|error| error.to_string())?;
    let id = vm.id().to_string();
    let result = tokio::select! {
        result = tokio::time::timeout(Duration::from_mins(15), execute(&vm, task, needs_node)) =>
            result.unwrap_or_else(|_| Err(format!("Forge task {task} timed out after 15 minutes"))),
        _ = tokio::signal::ctrl_c() => Err(format!("Forge task {task} interrupted")),
    };
    drop(vm);
    runtime
        .remove(&id, true)
        .await
        .map_err(|error| format!("Removing BoxLite guest {id}: {error}"))?;
    result
}

/// Use a Scryr-specific runtime home so shutdown never stops unrelated boxes.
pub(super) async fn run(workspace: &Path, task: &str, needs_node: bool) -> Result<(), String> {
    let workspace = workspace
        .canonicalize()
        .map_err(|error| error.to_string())?;
    let options = BoxOptions {
        rootfs: rootfs()?,
        cpus: Some(2.0),
        memory_mib: Some(2048),
        entrypoint: Some(vec!["/usr/bin/sleep".into()]),
        cmd: Some(vec!["infinity".into()]),
        volumes: vec![VolumeSpec::bind_mount(
            workspace.display().to_string(),
            "/workspace",
        )],
        ..BoxOptions::default()
    };
    let mut settings = BoxliteOptions::default();
    settings.home_dir = env::var_os("SCRYR_BOXLITE_STATE")
        .map_or_else(|| settings.home_dir.join("scryr-flows"), Into::into);
    let runtime = BoxliteRuntime::new(settings).map_err(|error| error.to_string())?;
    let result = run_guest(&runtime, options, task, needs_node).await;
    let shutdown = runtime
        .shutdown(None)
        .await
        .map_err(|error| error.to_string());
    result.and(shutdown)
}
