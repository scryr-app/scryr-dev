//! Collect a manifest-declared local `JUnit` report.
use crate::args::CollectArgs;
use crystal_core::reports::{Report, ReportData, validate_manifest_id};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::Read,
    path::{Component, Path},
    time::SystemTime,
};

/// Maximum `JUnit` XML size accepted by the report importers.
const MAX_REPORT_BYTES: u64 = 20_000_000;

/// Read a complete regular file under the entrypoint directory and use its modification time
/// as the observation time so repeated collection produces the same report.
fn read_report(path: &str, directory: &Path) -> Result<(ReportData, SystemTime), String> {
    let relative = Path::new(path);
    let drive_prefix =
        path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic();
    if path.contains(['\\', '\0'])
        || drive_prefix
        || !relative
            .components()
            .any(|c| matches!(c, Component::Normal(_)))
        || relative
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err("verification reportPath must be relative to the manifest entrypoint".into());
    }
    let candidate = directory.join(relative);
    let read = || -> Result<_, String> {
        let resolved = candidate.canonicalize().map_err(|e| e.to_string())?;
        if !resolved.starts_with(directory)
            || !fs::metadata(&resolved)
                .map_err(|e| e.to_string())?
                .is_file()
        {
            return Err("JUnit report must be a regular file inside the manifest directory".into());
        }
        let file = File::open(resolved).map_err(|e| e.to_string())?;
        let before = file.metadata().map_err(|e| e.to_string())?;
        let modified = before.modified().map_err(|e| e.to_string())?;
        let mut xml = String::new();
        let mut reader = file.take(MAX_REPORT_BYTES + 1);
        reader.read_to_string(&mut xml).map_err(|e| e.to_string())?;
        if xml.len() as u64 > MAX_REPORT_BYTES {
            return Err("JUnit report exceeds 20 MB".into());
        }
        let after = reader.get_ref().metadata().map_err(|e| e.to_string())?;
        if after.len() != before.len() || after.modified().map_err(|e| e.to_string())? != modified {
            return Err("JUnit report changed during collection; retry after the test run".into());
        }
        Ok((super::parsers::tests(&[xml], "junit")?, modified))
    };
    read().map_err(|error| format!("{}: {error}", candidate.display()))
}

/// Import the XML produced by a test runner through the same report endpoint as delivery.
pub(crate) async fn run_manifest(
    args: &CollectArgs,
    entrypoint: &Path,
    manifest: &Value,
    name: &str,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let path = manifest["verification"]["reportPath"]
        .as_str()
        .ok_or("Missing verification reportPath")?
        .to_owned();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let (data, observed_at) = tokio::task::spawn_blocking(move || read_report(&path, &directory))
        .await
        .map_err(|e| e.to_string())??;
    let local_run_id = observed_at
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| "JUnit report modification time precedes the Unix epoch")?;
    let run = std::env::var("GITHUB_RUN_ID").ok();
    let report_url = run.as_ref().and_then(|id| {
        let server = std::env::var("GITHUB_SERVER_URL").ok()?;
        let repo = std::env::var("GITHUB_REPOSITORY").ok()?;
        Some(format!(
            "{}/{repo}/actions/runs/{id}",
            server.trim_end_matches('/')
        ))
    });
    let report = Report {
        schema_version: 1,
        source: "junit".into(),
        scope: name.into(),
        run_id: run.unwrap_or_else(|| format!("local:{}", local_run_id.as_nanos())),
        attempt: std::env::var("GITHUB_RUN_ATTEMPT")
            .ok()
            .map(|v| {
                v.parse()
                    .map_err(|_| "GITHUB_RUN_ATTEMPT must be a positive integer")
            })
            .transpose()?
            .unwrap_or(1),
        commit_sha: args
            .common
            .git_commit_sha
            .clone()
            .or_else(|| std::env::var("GITHUB_SHA").ok()),
        branch: std::env::var("GITHUB_REF_NAME").ok(),
        observed_at: observed_at.into(),
        report_url,
        data,
    };
    report.validate()?;
    super::submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn junit_collection_keeps_failed_checks_and_reuses_the_file_timestamp() -> Result<(), String> {
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let directory = temp.path().canonicalize().map_err(|e| e.to_string())?;
        fs::write(
            directory.join("report.xml"),
            "<testsuite><testcase name='contract'><failure/></testcase></testsuite>",
        )
        .map_err(|e| e.to_string())?;
        let (data, observed_at) = read_report("report.xml", &directory)?;
        assert!(matches!(data, ReportData::Tests { failing: 1, .. }));
        assert_eq!(read_report("report.xml", &directory)?.1, observed_at);
        assert!(read_report("../report.xml", &directory).is_err());
        Ok(())
    }
}
