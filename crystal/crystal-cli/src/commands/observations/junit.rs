//! Collect a manifest-declared local `JUnit` report.
use super::local_report;
use crate::args::CollectArgs;
use crystal_core::reports::{ReportData, validate_manifest_id};
use serde_json::Value;
use std::{path::Path, time::SystemTime};

/// Read the complete XML file and use its modification time as the observation time.
fn read_report(path: &str, directory: &Path) -> Result<(ReportData, SystemTime), String> {
    let (xml, modified) = local_report::read(path, directory, "JUnit")?;
    let report_path = directory.join(path);
    let data = super::parsers::tests([(Some(report_path.as_path()), xml.as_str())], "junit")
        .map_err(|error| format!("{}: {error}", directory.join(path).display()))?;
    Ok((data, modified))
}

/// Import the XML produced by a test runner through the same report endpoint as delivery.
pub(crate) async fn run_manifest(
    args: &CollectArgs,
    entrypoint: &Path,
    manifest: &Value,
    name: &str,
    report_path: Option<&str>,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let path = report_path
        .or_else(|| manifest["verification"]["reportPath"].as_str())
        .ok_or("Missing verification reportPath")?
        .to_owned();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let (data, observed_at) = tokio::task::spawn_blocking(move || read_report(&path, &directory))
        .await
        .map_err(|e| e.to_string())??;
    let commit_sha = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok());
    let report = local_report::report("junit", name, commit_sha, observed_at, data)?;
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
