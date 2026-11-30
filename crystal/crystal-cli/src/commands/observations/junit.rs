//! Collect a manifest-declared local `JUnit` report.
use super::local_report;
use crate::args::CollectArgs;
use crystal_core::reports::{Report, ReportData, validate_manifest_id};
use serde_json::Value;
use std::{path::Path, time::SystemTime};

/// Read the complete XML file and use its modification time as the observation time.
fn read_report(path: &str, directory: &Path) -> Result<(ReportData, SystemTime), String> {
    let (xml, modified) = local_report::read(path, directory, "JUnit")?;
    let data = super::parsers::tests(&[xml], "junit")
        .map_err(|error| format!("{}: {error}", directory.join(path).display()))?;
    Ok((data, modified))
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
    let report_url = run.as_deref().and_then(local_report::github_run_url);
    let report = Report {
        schema_version: 1,
        source: "junit".into(),
        scope: name.into(),
        run_id: run.unwrap_or_else(|| format!("local:{}", local_run_id.as_nanos())),
        attempt: local_report::github_run_attempt()?,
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
    use std::fs;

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
