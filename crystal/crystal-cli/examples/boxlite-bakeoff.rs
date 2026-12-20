//! Run the trusted four-node workload against the optional embedded `BoxLite` SDK.

use std::error::Error;
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, Instant};

use boxlite::litebox::CopyOptions;
use boxlite::runtime::options::{
    BoxOptions, BoxliteOptions, CloneOptions, NetworkSpec, RootfsSpec,
};
use boxlite::{BoxCommand, BoxliteRuntime, LiteBox};
use clap::{Parser, ValueEnum};
use futures_util::{Stream, StreamExt};
use serde_json::json;
use sha2::{Digest, Sha256};
use tempfile::TempDir;

/// Trial error with its SDK or I/O diagnostic attached.
type Result<T> = std::result::Result<T, Box<dyn Error>>;
/// Maximum time for guest startup, execution, and transfers.
const DEADLINE: Duration = Duration::from_secs(120);
/// Largest trusted fixture output accepted by the host.
const OUTPUT_LIMIT: u64 = 1024 * 1024;

/// Options for a standalone Apple Silicon trial.
#[derive(Parser)]
struct Args {
    /// Path to the prepared, trusted Linux OCI image layout.
    rootfs: PathBuf,
    /// Path to the reviewed trial fixture.
    fixture: PathBuf,
    /// Number of cold/warm pairs. Preload and first boot are recorded separately.
    #[arg(long, default_value_t = 1)]
    pairs: u32,
    /// Change the API assertion to verify failed `JUnit` evidence.
    #[arg(long)]
    failing: bool,
    /// Run a lifecycle probe separately from the measured workload.
    #[arg(long, value_enum, conflicts_with = "failing")]
    probe: Option<Probe>,
}

/// Lifecycle checks run outside the timing samples.
#[derive(Clone, Copy, ValueEnum)]
enum Probe {
    /// Clone an empty prepared parent and compare child files.
    Clone,
    /// Interrupt a running guest worker from its parent process.
    Interrupt,
    /// Drain large stdout and stderr streams under a small retention cap.
    Streams,
}

/// Shared runtime and frozen image for a single trial invocation.
struct Executor {
    /// Private runtime that owns the trial guests.
    runtime: BoxliteRuntime,
    /// Linux image layout used for all guest starts.
    rootfs: PathBuf,
    /// Reviewed source, suites, and worker entry point.
    fixture: PathBuf,
    /// Origin for comparing job timestamps on one clock.
    epoch: Instant,
}

/// Declared output and status from one guest worker.
struct JobResult {
    /// Bytes read from the declared output file.
    output: Vec<u8>,
    /// Guest command exit status.
    exit: i32,
    /// Start of guest command execution relative to the trial origin.
    body_start_ms: u128,
    /// End of guest command execution relative to the trial origin.
    body_end_ms: u128,
}

/// Write one event to the trial JSONL stream.
fn emit(record: &serde_json::Value) {
    println!("{record}");
}

/// Drain a stream fully while retaining its first 32 KiB.
async fn drain(mut stream: impl Stream<Item = String> + Unpin) -> String {
    let mut log = String::new();
    while let Some(chunk) = stream.next().await {
        let remaining = 32_768_usize.saturating_sub(log.len());
        let boundary = chunk.floor_char_boundary(remaining.min(chunk.len()));
        log.push_str(&chunk[..boundary]);
    }
    log
}

/// Wait for worker exit while independently draining both output streams.
async fn exec(vm: &LiteBox, command: BoxCommand) -> Result<(i32, String, String)> {
    let mut execution = vm.exec(command).await?;
    let stdout = execution.stdout().ok_or("missing stdout stream")?;
    let stderr = execution.stderr().ok_or("missing stderr stream")?;
    let (result, stdout, stderr) = tokio::join!(execution.wait(), drain(stdout), drain(stderr));
    Ok((result?.exit_code, stdout, stderr))
}

impl Executor {
    /// Configure a disposable offline guest with the trial resource limits.
    fn options(&self) -> BoxOptions {
        BoxOptions {
            rootfs: RootfsSpec::RootfsPath(self.rootfs.to_string_lossy().into_owned()),
            cpus: Some(2.0),
            memory_mib: Some(2048),
            network: NetworkSpec::Disabled,
            cmd: Some(vec!["/usr/bin/sleep".into(), "infinity".into()]),
            ..BoxOptions::default()
        }
    }

    /// Stage declared inputs and remove the guest even after execution fails.
    async fn run(
        &self,
        run: u32,
        mode: &str,
        job: &str,
        sources: &[(&str, &[u8])],
    ) -> Result<JobResult> {
        let scratch = TempDir::new()?;
        for (name, bytes) in sources {
            fs::write(scratch.path().join(name), bytes)?;
        }

        let start = Instant::now();
        let vm = self.runtime.create(self.options(), None).await?;
        let created_ms = start.elapsed().as_millis();
        let id = vm.id().to_string();
        let result = tokio::select! {
            result = tokio::time::timeout(
                DEADLINE,
                self.run_guest(&vm, scratch.path(), job, sources, run, mode),
            ) => result.map_err(|error| -> Box<dyn Error> { Box::new(error) }).and_then(|inner| inner),
            signal = tokio::signal::ctrl_c() => match signal {
                Ok(()) => Err("interrupted".into()),
                Err(error) => Err(error.into()),
            },
        };
        let teardown = Instant::now();
        drop(vm);
        let removed = self.runtime.remove(&id, true).await;
        emit(&json!({
            "event": "job", "pair": run, "mode": mode, "job": job,
            "box": id, "create_ms": created_ms, "total_ms": start.elapsed().as_millis(),
            "remove_ms": teardown.elapsed().as_millis(),
            "error": result.as_ref().err().map(ToString::to_string),
            "cleanup_error": removed.as_ref().err().map(ToString::to_string),
        }));
        removed?;
        result
    }

    /// Boot the guest, run its worker, and retrieve the declared output.
    async fn run_guest(
        &self,
        vm: &LiteBox,
        scratch: &Path,
        job: &str,
        sources: &[(&str, &[u8])],
        run: u32,
        mode: &str,
    ) -> Result<JobResult> {
        let boot = Instant::now();
        vm.start().await?;
        let boot_ms = boot.elapsed().as_millis();
        let staging = Instant::now();
        let (code, stdout, stderr) =
            exec(vm, BoxCommand::new("/bin/mkdir").args(["-p", "/workspace"])).await?;
        if code != 0 {
            return Err(format!("could not create guest workspace: {stdout} {stderr}").into());
        }

        vm.copy_into(
            self.fixture.join("jobs.py"),
            "/workspace/jobs.py",
            CopyOptions::default(),
        )
        .await?;
        for (name, _) in sources {
            vm.copy_into(
                scratch.join(name),
                format!("/workspace/{name}"),
                CopyOptions::default(),
            )
            .await?;
        }

        let staging_ms = staging.elapsed().as_millis();
        let body_start_ms = self.epoch.elapsed().as_millis();
        let (exit, stdout, stderr) = exec(
            vm,
            BoxCommand::new("/usr/local/bin/python")
                .args(["/workspace/jobs.py", job])
                .env("PATH", "/usr/local/bin:/usr/bin:/bin"),
        )
        .await?;
        let body_end_ms = self.epoch.elapsed().as_millis();
        emit(&json!({
            "event": "worker", "pair": run, "mode": mode, "job": job,
            "boot_ms": boot_ms, "stage_ms": staging_ms, "body_start_ms": body_start_ms,
            "body_end_ms": body_end_ms, "exit": exit, "stdout": stdout, "stderr": stderr,
        }));
        if exit != 0 && (job == "build" || exit != 23) {
            return Err(format!("{job} returned {exit}").into());
        }

        let transfer = Instant::now();
        let output = scratch.join("output");
        vm.copy_out("/workspace/output", &output, CopyOptions::default())
            .await?;
        let metadata = fs::symlink_metadata(&output)?;
        if !metadata.is_file() || metadata.len() > OUTPUT_LIMIT {
            return Err(format!("{job} returned an invalid output file").into());
        }
        let output = fs::read(output)?;
        let mut digest = String::with_capacity(64);
        for byte in Sha256::digest(&output) {
            write!(digest, "{byte:02x}")?;
        }
        emit(&json!({
            "event": "output", "pair": run, "mode": mode, "job": job,
            "copy_out_ms": transfer.elapsed().as_millis(), "bytes": output.len(),
            "digest": digest,
        }));
        Ok(JobResult {
            output,
            exit,
            body_start_ms,
            body_end_ms,
        })
    }
}

/// Validate the normalized report against the expected suites and outcome.
fn junit(bytes: &[u8], names: &[&str], expected_failures: usize) -> Result<()> {
    let text = std::str::from_utf8(bytes)?;
    let xml = roxmltree::Document::parse(text)?;
    let root = xml.root_element();
    let suites: Vec<_> = root
        .children()
        .filter(|node| node.has_tag_name("testsuite"))
        .collect();
    let failures = root
        .descendants()
        .filter(|node| node.has_tag_name("failure"))
        .count();
    let cases = root
        .descendants()
        .filter(|node| node.has_tag_name("testcase"))
        .count();
    if !root.has_tag_name("testsuites")
        || suites
            .iter()
            .map(|node| node.attribute("name"))
            .ne(names.iter().copied().map(Some))
        || failures != expected_failures
        || cases != names.len()
        || root.descendants().any(|node| node.has_tag_name("error"))
    {
        return Err(format!("unexpected JUnit report: {text}").into());
    }
    Ok(())
}

/// Initialize isolated runtime state and verify the reopened inventory.
async fn run_trial(args: Args) -> Result<ExitCode> {
    if args.pairs == 0 {
        return Err("--pairs must be positive".into());
    }
    let epoch = Instant::now();
    let state = TempDir::with_prefix_in("scryr-boxlite-sdk-", "/private/tmp")?;
    let runtime = BoxliteRuntime::new(BoxliteOptions {
        home_dir: state.path().into(),
        ..BoxliteOptions::default()
    })?;
    emit(&json!({"event": "init", "elapsed_ms": epoch.elapsed().as_millis()}));
    let executor = Executor {
        runtime,
        rootfs: args.rootfs.canonicalize()?,
        fixture: args.fixture.canonicalize()?,
        epoch,
    };
    let trial = match args.probe {
        Some(probe) => run_probe(&executor, probe).await,
        None => measure(&executor, &args).await,
    };
    let remaining = executor.runtime.list_info().await?;
    emit(&json!({"event": "inventory", "boxes": remaining.len()}));
    if !remaining.is_empty() {
        let retained = state.keep();
        return Err(format!("BoxLite guests remained in {}", retained.display()).into());
    }
    executor.runtime.shutdown(None).await?;
    drop(executor);
    let reopened = BoxliteRuntime::new(BoxliteOptions {
        home_dir: state.path().into(),
        ..BoxliteOptions::default()
    })?;
    let boxes = reopened.list_info().await?.len();
    emit(&json!({"event": "reopen", "boxes": boxes}));
    reopened.shutdown(None).await?;
    if boxes != 0 {
        return Err("reopened runtime contained stale boxes".into());
    }
    trial
}

/// Run one lifecycle check with an explicitly retained guest.
async fn run_probe(executor: &Executor, probe: Probe) -> Result<ExitCode> {
    let vm = executor
        .runtime
        .create(
            BoxOptions {
                auto_delete: Some(0),
                ..executor.options()
            },
            None,
        )
        .await?;
    let id = vm.id().to_string();
    // Reacquire the handle to exercise persistence across a dropped handle.
    drop(vm);
    let vm = executor
        .runtime
        .get(&id)
        .await?
        .ok_or("could not reopen box handle")?;
    let result = match probe {
        Probe::Clone => clone_probe(&vm, &executor.runtime).await,
        Probe::Interrupt => interrupt_probe(&vm).await,
        Probe::Streams => stream_probe(&vm).await,
    };
    drop(vm);
    executor.runtime.remove(&id, true).await?;
    result.map(|()| ExitCode::SUCCESS)
}

/// Time clone creation and boot, then verify filesystem independence.
async fn clone_probe(parent: &LiteBox, runtime: &BoxliteRuntime) -> Result<()> {
    let prepared = Instant::now();
    parent.start().await?;
    parent.stop().await?;
    emit(&json!({"event": "clone_parent", "prepare_ms": prepared.elapsed().as_millis()}));
    let start = Instant::now();
    let clones = parent
        .clone_boxes(CloneOptions::default(), 2, Vec::new())
        .await?;
    emit(
        &json!({"event": "clone", "count": clones.len(), "elapsed_ms": start.elapsed().as_millis()}),
    );
    let probe = async {
        let [first, second] = clones.as_slice() else {
            return Err("expected two clones".into());
        };
        if first.id() == second.id() || parent.id() == first.id() || parent.id() == second.id() {
            return Err("clone reused a box identity".into());
        }
        let boot = Instant::now();
        tokio::try_join!(first.start(), second.start())?;
        emit(&json!({"event": "clone_boot", "elapsed_ms": boot.elapsed().as_millis()}));
        check_shell(
            first,
            "test ! -e /first && test ! -e /second && touch /first",
        )
        .await?;
        check_shell(
            second,
            "test ! -e /first && test ! -e /second && touch /second",
        )
        .await?;
        check_shell(first, "test -f /first && test ! -e /second").await?;
        let parent = runtime
            .get(parent.id().as_str())
            .await?
            .ok_or("could not reopen stopped clone parent")?;
        parent.start().await?;
        check_shell(&parent, "test ! -e /first && test ! -e /second").await?;
        emit(&json!({"event": "clone_isolation", "passed": true}));
        Ok(())
    }
    .await;
    for clone in clones {
        let id = clone.id().to_string();
        drop(clone);
        runtime.remove(&id, true).await?;
    }
    probe
}

/// Run a fixed guest shell assertion and surface diagnostic output.
async fn check_shell(vm: &LiteBox, script: &str) -> Result<()> {
    let (exit, _, stderr) = exec(vm, BoxCommand::new("/bin/sh").args(["-c", script])).await?;
    if exit != 0 {
        return Err(format!("guest command failed with status {exit}: {stderr}").into());
    }
    Ok(())
}

/// Cancel a ready guest worker when the controller receives SIGINT.
async fn interrupt_probe(vm: &LiteBox) -> Result<()> {
    vm.start().await?;
    let mut interrupt = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::interrupt())?;
    let mut execution = vm
        .exec(BoxCommand::new("/bin/sh").args(["-c", "echo ready; exec /usr/bin/sleep 30"]))
        .await?;
    let mut stdout = execution.stdout().ok_or("missing stdout stream")?;
    let ready = tokio::time::timeout(Duration::from_secs(5), stdout.next()).await?;
    if ready.as_deref().map(str::trim) != Some("ready") {
        return Err("interrupt worker did not signal readiness".into());
    }
    emit(&json!({"event": "interrupt_ready"}));
    tokio::select! {
        _ = interrupt.recv() => {},
        result = execution.wait() => return Err(format!("worker exited before interruption: {:?}", result?).into()),
    }
    let start = Instant::now();
    execution.kill().await?;
    let result = tokio::time::timeout(Duration::from_secs(5), execution.wait()).await??;
    emit(
        &json!({"event": "interrupt", "exit": result.exit_code, "elapsed_ms": start.elapsed().as_millis()}),
    );
    if result.exit_code == 0 {
        return Err("interrupted worker returned success".into());
    }
    Ok(())
}

/// Verify large streams drain without growing the retained output buffers.
async fn stream_probe(vm: &LiteBox) -> Result<()> {
    vm.start().await?;
    let command = BoxCommand::new("/usr/local/bin/python").args([
        "-c",
        "import sys; print('x' * 262144); print('y' * 262144, file=sys.stderr)",
    ]);
    let (exit, stdout, stderr) =
        tokio::time::timeout(Duration::from_secs(10), exec(vm, command)).await??;
    if exit != 0 || stdout.len() != 32768 || stderr.len() != 32768 {
        return Err("unexpected result when draining large output streams".into());
    }
    emit(
        &json!({"event": "streams", "retained_stdout": stdout.len(), "retained_stderr": stderr.len()}),
    );
    Ok(())
}

/// Run the cold and warm four-node workload and validate each report.
async fn measure(executor: &Executor, args: &Args) -> Result<ExitCode> {
    let service = fs::read(executor.fixture.join("server.ts"))?;
    let mut api = fs::read_to_string(executor.fixture.join("api.test.mjs"))?;
    if args.failing {
        api = api.replace("response.text(), \"1\"", "response.text(), \"2\"");
    }
    let health = fs::read(executor.fixture.join("health.test.mjs"))?;
    let preload = Instant::now();
    executor
        .run(0, "preload", "build", &[("server.ts", &service)])
        .await?;
    emit(&json!({"event": "preload", "elapsed_ms": preload.elapsed().as_millis()}));
    let mut cache = Vec::new();
    for pair in 0..args.pairs {
        for mode in ["cold", "warm"] {
            let start = Instant::now();
            if mode == "cold" {
                cache = executor
                    .run(pair, mode, "build", &[("server.ts", &service)])
                    .await?
                    .output;
            }
            let api_inputs = [
                ("server.mjs", cache.as_slice()),
                ("api.test.mjs", api.as_bytes()),
            ];
            let health_inputs = [
                ("server.mjs", cache.as_slice()),
                ("health.test.mjs", &health),
            ];
            let (api_result, health_result) = tokio::join!(
                executor.run(pair, mode, "api", &api_inputs),
                executor.run(pair, mode, "health", &health_inputs),
            );
            let api_result = api_result?;
            let health_result = health_result?;
            let failed = usize::from(args.failing);
            junit(&api_result.output, &["api-1"], failed)?;
            junit(&health_result.output, &["health-1"], 0)?;
            let overlapping_workers = api_result.body_start_ms < health_result.body_end_ms
                && health_result.body_start_ms < api_result.body_end_ms;
            let merge = executor
                .run(
                    pair,
                    mode,
                    "merge",
                    &[
                        ("api.xml", &api_result.output),
                        ("health.xml", &health_result.output),
                    ],
                )
                .await?;
            junit(&merge.output, &["api-1", "health-1"], failed)?;
            if (merge.exit != 0) != args.failing
                || (api_result.exit != 0) != args.failing
                || health_result.exit != 0
            {
                return Err("unexpected worker exit status".into());
            }
            emit(&json!({
                "event": "run", "pair": pair, "mode": mode, "guest_count": if mode == "cold" {4} else {3},
                "elapsed_ms": start.elapsed().as_millis(), "overlapping_workers": overlapping_workers,
                "tests": 2, "failures": failed, "junit": std::str::from_utf8(&merge.output)?,
            }));
        }
    }
    Ok(if args.failing {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    })
}

/// Run the requested trial and emit an infrastructure error when it fails.
#[tokio::main]
async fn main() -> ExitCode {
    match run_trial(Args::parse()).await {
        Ok(status) => status,
        Err(error) => {
            emit(&json!({"event": "error", "error": error.to_string()}));
            ExitCode::FAILURE
        }
    }
}
