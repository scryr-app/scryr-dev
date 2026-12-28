//! Single-job SDK host. Built against SmolVM's own lockfile (see build.sh).
use smolvm::{
    data::image_source::{self, ResolvedImage},
    embedded::{bundle, EmbeddedRuntime, MachineSpec},
    HostMount, VmResources,
};
use std::{
    env,
    io::Write,
    time::{Duration, Instant},
};

type Result<T> = anyhow::Result<T>;

fn time<T>(id: &str, name: &str, phase: &str, f: impl FnOnce() -> Result<T>) -> Result<T> {
    let start = Instant::now();
    let result = f();
    // Workers share stderr across processes. Emit the prefix, JSON and newline together.
    let event = serde_json::json!({
        "phase": phase, "machine": name, "id": id,
        "ms": start.elapsed().as_millis(), "status": i32::from(result.is_err()),
    });
    let _ = std::io::stderr()
        .lock()
        .write_all(format!("scryr-job {event}\n").as_bytes());
    result
}

fn run(rt: &EmbeddedRuntime, name: &str, id: &str, input: &str, output: &str) -> Result<()> {
    let digest = env::var("SCRYR_SMOLVM_SHA256")?;
    let image = format!("local:{digest}");
    anyhow::ensure!(
        image_source::archive_file_for_ref(&image).is_some(),
        "missing staged image"
    );
    let spec = MachineSpec {
        name: name.into(),
        image: Some(image),
        command: vec!["sleep".into(), "150".into()],
        resources: VmResources {
            cpus: 2,
            memory_mib: 2048,
            network: false,
            ..Default::default()
        },
        mounts: vec![
            HostMount::new(input, "/inputs", true)?,
            HostMount::new(output, "/outputs", false)?,
        ],
        ..Default::default()
    };
    time(id, name, "create", || Ok(rt.create_machine(spec)?))?;
    let result = time(id, name, "start", || Ok(rt.start_machine(name)?)).and_then(|()| {
        time(id, name, "exec", || {
            let (code, stdout, stderr) = rt.exec(
                name,
                vec!["python".into(), "-I".into(), "/opt/worker.py".into()],
                vec![],
                None,
                Some(Duration::from_secs(120)),
            )?;
            std::io::stderr().write_all(&stdout)?;
            std::io::stderr().write_all(&stderr)?;
            anyhow::ensure!(code == 0, "worker exited with {code}");
            Ok(())
        })
    });
    // SDK deletion stops the guest and removes its storage.
    let cleanup = time(id, name, "delete", || Ok(rt.delete_machine(name)?));
    result.and(cleanup)
}

fn main() -> Result<()> {
    smolvm::process::apply_system_data_root(false);
    let args: Vec<_> = env::args().skip(1).collect();
    if let [mode, path, token] = args.as_slice() {
        if mode == "_boot-vm-owned" {
            return Ok(smolvm::internal_boot::run_owned(
                path.into(),
                token.clone(),
            )?);
        }
    }
    let exe = env::current_exe()?;
    bundle::set_bundle(bundle::Bundle {
        lib_dir: Some(exe.parent().unwrap().join("lib")),
        boot_binary: Some(exe),
        ..Default::default()
    })
    .map_err(|_| anyhow::anyhow!("conflicting SDK bundle"))?;
    let rt = EmbeddedRuntime::new()?;
    match args.as_slice() {
        [mode, path] if mode == "prepare" => {
            let ResolvedImage::Local { reference, .. } =
                image_source::resolve(image_source::classify(path))?
            else {
                anyhow::bail!("expected local archive")
            };
            anyhow::ensure!(
                image_source::local_archive_hash(&reference)
                    == Some(&env::var("SCRYR_SMOLVM_SHA256")?),
                "archive digest mismatch"
            );
            Ok(())
        }
        [mode, name] if mode == "cleanup" => Ok(rt.delete_machine(name)?),
        [mode, name, id, input, output] if mode == "run" => run(&rt, name, id, input, output),
        _ => anyhow::bail!("invalid SDK worker request"),
    }
}
