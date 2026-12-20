//! Local, trusted collector DAG execution. Each edge is a verified, private copy.
#[cfg(feature = "boxlite-bakeoff")]
mod boxlite;
mod smolvm;

use crystal_core::reports::ReportData;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::{self, Error, Result, Write},
    path::{Component, Path, PathBuf},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tempfile::{NamedTempFile, TempDir};

/// Format before writing so guest output cannot split a metric across writes.
fn event(value: &Value) {
    let _ = io::stderr()
        .lock()
        .write_all(format!("scryr-job {value}\n").as_bytes());
}

/// Maximum combined bytes for one artifact in the trusted trial.
const LIMIT: u64 = 32 * 1024 * 1024;

/// Hash the local worker archive before either backend looks up cached artifacts.
fn archive_digest(path: &Path) -> std::result::Result<String, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        let count = io::Read::read(&mut file, &mut buffer).map_err(|e| e.to_string())?;
        if count == 0 {
            break;
        }
        hash.update(&buffer[..count]);
    }
    Ok(hex(&hash.finalize()))
}

/// Lowercase wire digest.
fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(text, "{byte:02x}");
    }
    text
}

/// A portable source or output name, never a host path.
fn relative(name: &str) -> Result<&Path> {
    let path = Path::new(name);
    if name.is_empty()
        || name.contains(['\\', '\0'])
        || !path.components().all(|c| matches!(c, Component::Normal(_)))
    {
        return Err(Error::other(format!("invalid job path {name:?}")));
    }
    Ok(path)
}

/// Reject links even when they currently point inside the workspace.
fn resolve(root: &Path, name: &str) -> Result<PathBuf> {
    let mut path = root.to_owned();
    for part in relative(name)? {
        path.push(part);
        if path.symlink_metadata()?.is_symlink() {
            return Err(Error::other(format!("job symlink: {name}")));
        }
    }
    Ok(path)
}

/// Read ordinary files only, with no aliases to other jobs.
fn read(path: &Path, remaining: u64) -> Result<Vec<u8>> {
    let meta = path.symlink_metadata()?;
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&meta) != 1 {
        return Err(Error::other("job file has hard links"));
    }
    if !meta.is_file() || meta.len() > remaining {
        return Err(Error::other(format!(
            "invalid or oversized file: {}",
            path.display()
        )));
    }
    fs::read(path)
}

/// Flatten directories in wire order; no links, special files or empty branches.
fn entries(root: &Path, prefix: &str, files: &mut BTreeSet<String>) -> Result<()> {
    let mut found = false;
    for entry in fs::read_dir(root)? {
        found = true;
        let entry = entry?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| Error::other("non-UTF8 artifact"))?;
        let path = format!("{prefix}{name}");
        relative(&path)?;
        let kind = entry.file_type()?;
        if kind.is_dir() && path.matches('/').count() < 32 {
            entries(&entry.path(), &format!("{path}/"), files)?;
        } else if !kind.is_file() || files.len() >= 4096 || !files.insert(path) {
            return Err(Error::other("invalid artifact tree"));
        }
    }
    if !found {
        return Err(Error::other("empty artifact directory"));
    }
    Ok(())
}

/// Hash exactly the bytes copied. File modes are normalized on import.
fn transfer(src: &Path, dst: &Path, directory: bool) -> Result<(String, u64)> {
    if !directory {
        let bytes = read(src, LIMIT)?;
        fs::write(dst, &bytes)?;
        return Ok((hex(&Sha256::digest(&bytes)), bytes.len() as u64));
    }
    if !src.symlink_metadata()?.is_dir() {
        return Err(Error::other("expected directory artifact"));
    }
    let mut files = BTreeSet::new();
    entries(src, "", &mut files)?;
    let mut hash = Sha256::new();
    let mut size = 0;
    fs::create_dir(dst)?;
    for file in files {
        let bytes = read(&src.join(&file), LIMIT - size)?;
        let target = dst.join(&file);
        fs::create_dir_all(
            target
                .parent()
                .ok_or_else(|| Error::other("missing parent"))?,
        )?;
        fs::write(target, &bytes)?;
        size += bytes.len() as u64;
        hash.update(file.as_bytes());
        hash.update([0]);
        hash.update(Sha256::digest(&bytes));
    }
    Ok((hex(&hash.finalize()), size))
}

/// Versioned guest result.
#[derive(Serialize, Deserialize, Clone)]
struct Receipt {
    /// Protocol version.
    version: u8,
    /// Guest-relative artifact path.
    path: String,
    /// Runner exit code, distinct from worker status.
    exit_code: i32,
    /// Digest over the returned bytes.
    sha256: String,
    /// Total file bytes.
    size: u64,
}

/// An artifact owned by this run, independent of cache eviction.
struct Artifact {
    /// Host-local content.
    path: PathBuf,
    /// Revalidated guest receipt.
    receipt: Receipt,
}

/// Validate guest returns and cached data at the same boundary.
fn import(src: &Path, dst: &Path, mut receipt: Receipt, directory: bool) -> Result<Artifact> {
    if receipt.version != 1 || (directory && receipt.exit_code != 0) {
        return Err(Error::other("unsupported result or failed build"));
    }
    let (digest, size) = transfer(src, dst, directory)?;
    if digest != receipt.sha256 || size != receipt.size {
        return Err(Error::other("artifact digest or byte count mismatch"));
    }
    if !directory {
        let xml = fs::read_to_string(dst)?;
        let ReportData::Tests {
            failing, errors, ..
        } = super::observations::parsers::tests([(None, xml.as_str())], "junit")
            .map_err(Error::other)?
        else {
            return Err(Error::other("expected JUnit evidence"));
        };
        if failing + errors > 0 {
            receipt.exit_code = receipt.exit_code.max(1);
        } else if receipt.exit_code != 0 {
            return Err(Error::other("runner failed without failing JUnit evidence"));
        }
    }
    Ok(Artifact {
        path: dst.to_owned(),
        receipt,
    })
}

/// Key-to-blob mapping. No source or guest logs are retained.
#[derive(Serialize, Deserialize)]
struct Entry {
    /// Original execution revision.
    revision: String,
    /// Original execution time, Unix seconds.
    executed: u64,
    /// Output digest and kind-independent metadata.
    result: Receipt,
}

/// OS releases locks on interruption. Keep lock files to avoid inode races.
fn lock(path: &Path) -> Result<File> {
    let file = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)?;
    file.lock()?;
    Ok(file)
}

/// Inspect only a verified digest within the private cache.
fn lookup(cache: &Path, key: &str, dst: &Path, directory: bool) -> Result<(Artifact, Entry)> {
    let _guard = lock(&cache.join("index.lock"))?;
    let entry: Entry = serde_json::from_slice(&read(&cache.join(key), 65536)?)?;
    let digest = &entry.result.sha256;
    if digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
        || entry.result.exit_code != 0
    {
        return Err(Error::other("corrupt cache index"));
    }
    let artifact = import(
        &cache.join("blobs").join(digest),
        dst,
        entry.result.clone(),
        directory,
    )?;
    Ok((artifact, entry))
}

/// Publish the verified blob before replacing the lookup index.
fn publish(
    cache: &Path,
    key: &str,
    artifact: &Artifact,
    directory: bool,
    revision: &str,
) -> Result<()> {
    let _guard = lock(&cache.join("index.lock"))?;
    let blobs = cache.join("blobs");
    fs::create_dir_all(&blobs)?;
    let temp = TempDir::new_in(cache)?;
    let staged = temp.path().join("data");
    let target = blobs.join(&artifact.receipt.sha256);
    transfer(&artifact.path, &staged, directory)?;
    if target.symlink_metadata().is_ok() {
        fs::rename(&target, temp.path().join("old"))?;
    }
    fs::rename(staged, target)?;
    let mut index = NamedTempFile::new_in(cache)?;
    serde_json::to_writer(
        &mut index,
        &Entry {
            revision: revision.into(),
            executed: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(Error::other)?
                .as_secs(),
            result: artifact.receipt.clone(),
        },
    )?;
    index.persist(cache.join(key))?;
    evict(&blobs)
}

/// Evict oldest content above 512 MiB. Dangling keys become ordinary misses.
fn evict(blobs: &Path) -> Result<()> {
    let mut sizes = Vec::new();
    for item in fs::read_dir(blobs)? {
        let item = item?;
        let path = item.path();
        let meta = path.symlink_metadata()?;
        let size = if meta.is_dir() {
            let mut files = BTreeSet::new();
            entries(&path, "", &mut files)?;
            files.into_iter().try_fold(0_u64, |sum, name| {
                Ok::<_, Error>(sum + path.join(name).metadata()?.len())
            })?
        } else {
            meta.len()
        };
        sizes.push((meta.modified()?, path, size, meta.is_dir()));
    }
    sizes.sort_unstable();
    let mut total = 0;
    for (_, path, size, dir) in sizes.into_iter().rev() {
        total += size;
        if total > 512 * 1024 * 1024 {
            if dir {
                fs::remove_dir_all(path)?;
            } else {
                fs::remove_file(path)?;
            }
        }
    }
    Ok(())
}

/// Object field required by the execution protocol.
fn string<'a>(value: &'a Value, field: &str) -> Result<&'a str> {
    value[field]
        .as_str()
        .ok_or_else(|| Error::other(format!("invalid plan field {field}")))
}

/// A stage has a stable name and a binding for every parameter.
fn inputs(node: &Value) -> Result<&serde_json::Map<String, Value>> {
    node["inputs"]
        .as_object()
        .ok_or_else(|| Error::other("missing input bindings"))
}

/// Validate the complete dependency graph before booting a machine.
fn batches(plan: &Value) -> Result<Vec<Vec<&Value>>> {
    let mut nodes = BTreeMap::new();
    for node in plan["nodes"]
        .as_array()
        .ok_or_else(|| Error::other("missing nodes"))?
    {
        let id = string(node, "id")?;
        let vm = &node["vm"];
        let forge = &plan["forges"][string(vm, "forge")?];
        if vm["base"] != "debian:bookworm-slim"
            || vm["cpus"] != 2
            || vm["memory_mib"] != 2048
            || vm["timeout_seconds"] != 120
            || vm["network"] != "loopback"
            || forge["tools"] != json!({"python":"3.14.6","node":"26.15.0","npm:esbuild":"0.25.12"})
        {
            return Err(Error::other(format!(
                "{id}: runtime policy or tools differ from pinned worker image"
            )));
        }
        if nodes.insert(id, node).is_some()
            || !matches!(string(node, "cache")?, "auto" | "never")
            || !node["function"].is_string()
            || !node["fingerprint"].is_string()
            || !node["schema"]["properties"]["path"].is_object()
        {
            return Err(Error::other(format!(
                "{id}: duplicate or unsupported job (single artifact required)"
            )));
        }
        for binding in inputs(node)?.values() {
            if binding.get("field").is_some_and(|v| !v.is_null()) {
                return Err(Error::other(
                    "SmolVM trial does not support composite artifacts",
                ));
            }
        }
    }
    let root = string(plan, "root")?;
    if plan["version"] != 1 || nodes.get(root).is_none_or(|n| n["output"] != "JUnitReport") {
        return Err(Error::other("expected v1 JUnit DAG"));
    }
    let mut ready = BTreeSet::new();
    let mut groups = vec![];
    while !nodes.is_empty() {
        let mut group = Vec::new();
        for (&id, &node) in &nodes {
            if inputs(node)?.values().all(|binding| {
                binding["node"]
                    .as_str()
                    .is_none_or(|dep| ready.contains(dep))
            }) {
                group.push((id, node));
                if group.len() == 2 {
                    break;
                }
            }
        }
        if group.is_empty() {
            return Err(Error::other("cycle or missing dependency"));
        }
        for (id, _) in &group {
            nodes.remove(id);
            ready.insert(*id);
        }
        groups.push(group.into_iter().map(|(_, node)| node).collect());
    }
    Ok(groups)
}

/// Both execution slots borrow one invocation-scoped runtime.
type Execute<'a> = dyn Fn(&Path, &Path, &str) -> std::result::Result<(), String> + Sync + 'a;

/// Immutable invocation context shared by both execution slots.
struct Run<'a> {
    /// Common monotonic origin for overlap measurements.
    origin: Instant,
    /// Private, temporary staging root.
    work: &'a Path,
    /// Persistent cache scoped by operator trust boundary.
    cache: &'a Path,
    /// Frozen declaration text.
    manifest: Vec<u8>,
    /// Source bytes captured once before scheduling.
    sources: BTreeMap<String, Vec<u8>>,
    /// Pinned toolchain identity.
    image: &'a str,
    /// Producer provenance.
    revision: &'a str,
    /// Collector selected by the CLI.
    collector: &'a str,
    /// Runtime entrypoint, injectable in unit tests.
    execute: &'a Execute<'a>,
}

impl Run<'_> {
    /// Copy only declared inputs and generate a path-independent key.
    fn stage(
        &self,
        node: &Value,
        input: &Path,
        done: &BTreeMap<String, Artifact>,
    ) -> Result<String> {
        fs::create_dir(input)?;
        fs::write(input.join("index.scry"), &self.manifest)?;
        let mut bindings = json!({});
        let mut identities = json!({});
        for (i, (param, binding)) in inputs(node)?.iter().enumerate() {
            if let Some(value) = binding.get("value") {
                bindings[param] = json!({"value":value});
                identities[param] = bindings[param].clone();
                continue;
            }
            let port = format!("port-{i}");
            fs::create_dir(input.join(&port))?;
            if let Some(source) = binding["source"].as_str() {
                let bytes = self
                    .sources
                    .get(source)
                    .ok_or_else(|| Error::other("missing source"))?;
                let file = relative(source)?
                    .file_name()
                    .and_then(|s| s.to_str())
                    .ok_or_else(|| Error::other("empty source"))?;
                let path = format!("{port}/{file}");
                fs::write(input.join(&path), bytes)?;
                bindings[param] = json!({"path":path});
                identities[param] = json!({"source":source,"sha256":hex(&Sha256::digest(bytes))});
            } else {
                let artifact = done
                    .get(string(binding, "node")?)
                    .ok_or_else(|| Error::other("missing output"))?;
                let directory = artifact.path.is_dir();
                let path = format!(
                    "{port}/{}",
                    if directory { "artifact" } else { "result.xml" }
                );
                let (digest, _) = transfer(&artifact.path, &input.join(&path), directory)?;
                let code = artifact.receipt.exit_code;
                bindings[param] = json!({"path":path,"exit_code":code});
                identities[param] = json!({"directory":directory,"sha256":digest,"exit_code":code});
            }
        }
        let request = json!({"version":1,"collector":self.collector,"id":node["id"],"function":node["function"],"inputs":bindings,"manifest_sha256":hex(&Sha256::digest(&self.manifest))});
        fs::write(input.join("request.json"), serde_json::to_vec(&request)?)?;
        let identity = json!({"protocol":1,"image":self.image,"os":"linux","arch":std::env::consts::ARCH,"vm":node["vm"],"function":node["function"],"fingerprint":node["fingerprint"],"inputs":identities,"output":node["schema"]});
        Ok(hex(&Sha256::digest(serde_json::to_vec(&identity)?)))
    }

    /// Coalesce identical misses under a per-key lock, including across processes.
    fn job(&self, node: &Value, done: &BTreeMap<String, Artifact>) -> Result<Artifact> {
        let start = Instant::now();
        let start_ms = start.duration_since(self.origin).as_millis();
        let id = string(node, "id")?;
        let stage = TempDir::new_in(self.work)?;
        let input = stage.path().join("input");
        let output = stage.path().join("output");
        let dst = stage.path().join("verified");
        let key = self.stage(node, &input, done)?;
        let directory = string(node, "output")? != "JUnitReport";
        let cached = node["cache"] == "auto";
        let _guard = if cached {
            Some(lock(&self.cache.join(format!("{key}.lock")))?)
        } else {
            None
        };
        let reason = if cached {
            match lookup(self.cache, &key, &dst, directory) {
                Ok((artifact, entry)) => {
                    event(
                        &json!({"phase":"job","id":id,"start_ms":start_ms,"end_ms":self.origin.elapsed().as_millis(),"cache":"hit","reason":"verified","bytes":artifact.receipt.size,"stage_ms":start.elapsed().as_millis(),"guest_ms":0,"key":key,"revision":entry.revision,"executed":entry.executed,"ms":start.elapsed().as_millis()}),
                    );
                    let _ = stage.keep();
                    return Ok(artifact);
                }
                Err(err) => {
                    if dst.is_dir() {
                        fs::remove_dir_all(&dst)?;
                    } else if dst.exists() {
                        fs::remove_file(&dst)?;
                    }
                    if err.kind() == io::ErrorKind::NotFound {
                        "missing"
                    } else {
                        "invalid"
                    }
                }
            }
        } else {
            "never"
        };
        let staged = start.elapsed();
        fs::create_dir(&output)?;
        (self.execute)(&input, &output, id).map_err(Error::other)?;
        let executed = start.elapsed();
        let receipt: Receipt = serde_json::from_slice(&read(&output.join("result.json"), 65536)?)?;
        let artifact = import(&resolve(&output, &receipt.path)?, &dst, receipt, directory)?;
        if cached && artifact.receipt.exit_code == 0 {
            publish(self.cache, &key, &artifact, directory, self.revision)?;
        }
        event(
            &json!({"phase":"job","id":id,"start_ms":start_ms,"end_ms":self.origin.elapsed().as_millis(),"cache":"miss","reason":reason,"key":key,"stage_ms":staged.as_millis(),"guest_ms":executed.saturating_sub(staged).as_millis(),"bytes":artifact.receipt.size,"ms":start.elapsed().as_millis()}),
        );
        let _ = stage.keep();
        Ok(artifact)
    }
}

/// Snapshot all declared sources, then run at most two ready jobs together.
fn schedule(
    manifest_dir: &Path,
    plan: &Value,
    revision: &str,
    cache: &Path,
    image: &str,
    execute: &Execute<'_>,
) -> Result<(PathBuf, i32)> {
    let groups = batches(plan)?;
    let work = TempDir::new()?;
    let mut run = Run {
        origin: Instant::now(),
        work: work.path(),
        cache,
        manifest: read(&manifest_dir.join("index.scry"), LIMIT)?,
        sources: BTreeMap::new(),
        image,
        revision,
        collector: string(plan, "collector")?,
        execute,
    };
    for node in groups.iter().flatten() {
        for binding in inputs(node)?.values() {
            if let Some(source) = binding["source"].as_str() {
                if !run.sources.contains_key(source) {
                    run.sources
                        .insert(source.into(), read(&resolve(manifest_dir, source)?, LIMIT)?);
                }
            } else if !binding["node"].is_string() && binding.get("value").is_none() {
                return Err(Error::other("invalid input binding"));
            }
        }
    }
    fs::create_dir_all(cache)?;
    let mut done = BTreeMap::new();
    for group in groups {
        let results = std::thread::scope(|scope| {
            // Start both slots before waiting for either one.
            let mut tasks = Vec::with_capacity(group.len());
            for node in &group {
                tasks.push(scope.spawn(|| run.job(node, &done)));
            }
            tasks
                .into_iter()
                .map(|task| task.join().map_err(|_| Error::other("job panicked"))?)
                .collect::<Result<Vec<_>>>()
        })?;
        for (node, artifact) in group.into_iter().zip(results) {
            done.insert(string(node, "id")?.to_owned(), artifact);
        }
    }
    let root = done
        .get(string(plan, "root")?)
        .ok_or_else(|| Error::other("missing root"))?;
    let mut report = tempfile::Builder::new().suffix(".xml").tempfile()?;
    report.write_all(&read(&root.path, LIMIT)?)?;
    Ok((report.keep()?.1, root.receipt.exit_code))
}

/// Execute a trusted plan and return private terminal XML owned by the caller.
pub(super) fn run(
    manifest_dir: &Path,
    plan: &Value,
    revision: &str,
    runtime: &str,
) -> std::result::Result<(PathBuf, i32), String> {
    let cache = std::env::var_os("SCRYR_JOB_CACHE")
        .map_or_else(|| manifest_dir.join(".scryr/job-cache"), PathBuf::from);
    let dispatch = |image: &str, execute: &Execute<'_>| {
        schedule(manifest_dir, plan, revision, &cache, image, execute).map_err(|e| e.to_string())
    };
    match runtime {
        "smolvm" => dispatch(&smolvm::image_digest()?, &smolvm::execute),
        #[cfg(feature = "boxlite-bakeoff")]
        "boxlite" => boxlite::run(dispatch),
        #[cfg(not(feature = "boxlite-bakeoff"))]
        "boxlite" => Err("Rebuild scryr with --features boxlite-bakeoff".into()),
        _ => Err(format!("Unsupported job runtime: {runtime}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Count real scheduler calls, excluding cache hits.
    static BUILDS: AtomicUsize = AtomicUsize::new(0);
    /// Independent cacheable consumer.
    static COPIES: AtomicUsize = AtomicUsize::new(0);
    /// Tests must always run.
    static TESTS: AtomicUsize = AtomicUsize::new(0);

    /// Produce the same file protocol as the guest, without invoking a runtime.
    fn record(input: &Path, output: &Path, id: &str) -> std::result::Result<(), String> {
        fn write(input: &Path, output: &Path, id: &str) -> Result<()> {
            let report = matches!(id, "api" | "health" | "merge");
            let path = output.join("artifact");
            if report {
                TESTS.fetch_add(1, Ordering::SeqCst);
                fs::write(
                    &path,
                    "<testsuite><testcase name='t'><failure/></testcase></testsuite>",
                )?;
            } else {
                fs::create_dir(&path)?;
                let source = if id == "build" {
                    BUILDS.fetch_add(1, Ordering::SeqCst);
                    "port-0/source"
                } else {
                    COPIES.fetch_add(1, Ordering::SeqCst);
                    "port-0/artifact/data"
                };
                fs::copy(input.join(source), path.join("data"))?;
            }
            let temp = TempDir::new()?;
            let (sha256, size) = transfer(&path, &temp.path().join("copy"), !report)?;
            let receipt = Receipt {
                version: 1,
                path: "artifact".into(),
                exit_code: i32::from(report),
                sha256,
                size,
            };
            fs::write(output.join("result.json"), serde_json::to_vec(&receipt)?)
        }
        write(input, output, id).map_err(|e| e.to_string())
    }

    /// Fan-out, fan-in, and one independently cached downstream artifact.
    fn graph() -> Value {
        let node = |id: &str, inputs: Value, report: bool| {
            json!({
                "id":id,"function":id,"cache":if report{"never"}else{"auto"},
                "inputs":inputs,"fingerprint":"v1","output":if report{"JUnitReport"}else{"Build"},
                "schema":{"properties":{"path":{}}},
                "vm":{"base":"debian:bookworm-slim","cpus":2,"memory_mib":2048,"timeout_seconds":120,"network":"loopback","forge":"ci"}
            })
        };
        json!({"version":1,"collector":"tests","root":"merge",
            "forges":{"ci":{"tools":{"python":"3.14.6","node":"26.15.0","npm:esbuild":"0.25.12"}}},
            "nodes":[
                node("build",json!({"arg":{"source":"source"}}),false),
                node("copy",json!({"arg":{"node":"build"}}),false),
                node("api",json!({"arg":{"node":"build"}}),true),
                node("health",json!({"arg":{"node":"build"}}),true),
                node("merge",json!({"a":{"node":"api"},"b":{"node":"health"}}),true)
            ]
        })
    }

    #[test]
    fn keys_track_content_and_deduplicate_concurrent_misses() -> Result<()> {
        let temp = TempDir::new()?;
        let dir = temp.path();
        let cache = dir.join("cache");
        fs::write(dir.join("index.scry"), "trusted fixture")?;
        let mut plan = graph();
        let run = |plan: &Value| -> Result<()> {
            let (file, exit) = schedule(dir, plan, "revision", &cache, "image", &record)?;
            assert_eq!(exit, 1);
            fs::remove_file(file)
        };
        assert!(run(&plan).is_err());
        assert_eq!(BUILDS.load(Ordering::SeqCst), 0);
        fs::write(dir.join("source"), "original")?;
        std::thread::scope(|s| -> Result<()> {
            let other = s.spawn(|| run(&plan));
            run(&plan)?;
            other
                .join()
                .map_err(|_| Error::other("concurrent run failed"))?
        })?;
        assert_eq!(BUILDS.load(Ordering::SeqCst), 1);
        assert_eq!(COPIES.load(Ordering::SeqCst), 1);
        assert_eq!(TESTS.load(Ordering::SeqCst), 6);
        plan["nodes"][0]["fingerprint"] = json!("updated");
        run(&plan)?;
        assert_eq!(BUILDS.load(Ordering::SeqCst), 2);
        assert_eq!(COPIES.load(Ordering::SeqCst), 1);
        for blob in fs::read_dir(cache.join("blobs"))? {
            fs::write(blob?.path().join("data"), "bad")?;
        }
        run(&plan)?;
        assert_eq!(BUILDS.load(Ordering::SeqCst), 3);
        fs::write(dir.join("source"), "different")?;
        run(&plan)?;
        assert_eq!(COPIES.load(Ordering::SeqCst), 2);
        Ok(())
    }

    #[test]
    fn reject_cycles_escapes_and_inconsistent_evidence() -> Result<()> {
        let mut plan = graph();
        plan["nodes"][0]["inputs"]["arg"] = json!({"node":"merge"});
        assert!(batches(&plan).is_err());
        let temp = TempDir::new()?;
        let dir = temp.path();
        assert!(resolve(dir, "../bad").is_err());
        assert!(resolve(dir, "/etc/passwd").is_err());
        let src = dir.join("report");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&src, dir.join("alias"))?;
            assert!(resolve(dir, "alias").is_err());
        }
        for xml in ["invalid", "<testsuite><testcase name='pass'/></testsuite>"] {
            fs::write(&src, xml)?;
            let receipt = Receipt {
                version: 1,
                path: "report".into(),
                exit_code: 2,
                sha256: hex(&Sha256::digest(xml)),
                size: xml.len() as u64,
            };
            assert!(import(&src, &dir.join("copy"), receipt, false).is_err());
        }
        Ok(())
    }
}
