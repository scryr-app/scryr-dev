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

/// Resolve provenance before starting any machines. A dry run can run outside Git.
fn revision(args: &CollectArgs, directory: &Path) -> Result<Option<String>, String> {
    let sha = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok())
        .or_else(|| {
            let output = std::process::Command::new("git")
                .args(["rev-parse", "--verify", "HEAD"])
                .current_dir(directory)
                .output()
                .ok()?;
            output
                .status
                .success()
                .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        });
    if sha
        .as_deref()
        .is_some_and(crystal_core::reports::is_full_commit_sha)
        || (args.dry_run && sha.is_none())
    {
        Ok(sha)
    } else {
        Err("A full Git revision is required for job evidence. Use --git-commit-sha".into())
    }
}

/// Consume only the scheduler's fresh output, even on an invalid test result.
fn consume(path: &Path, exit: i32) -> Result<(ReportData, SystemTime, bool), String> {
    let directory = path
        .parent()
        .ok_or("Missing job output directory")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid job output file")?;
    let parsed = read_report(name, &directory);
    std::fs::remove_file(path).map_err(|e| format!("Cannot remove temporary report: {e}"))?;
    let (data, observed_at) = parsed?;
    let failed =
        matches!(data, ReportData::Tests { failing, errors, .. } if failing != 0 || errors != 0);
    if exit != 0 && !failed {
        return Err(format!(
            "Job exited {exit} without a failing test in its JUnit report"
        ));
    }
    Ok((data, observed_at, failed))
}

/// Normalize a DAG result with the file collector's parser and report identity.
pub(crate) async fn run_plan(
    args: &CollectArgs,
    entrypoint: &Path,
    plan: &Value,
) -> Result<(), String> {
    let manifest = plan["manifest"].as_str().ok_or("Missing job manifest")?;
    validate_manifest_id(manifest)?;
    let name = plan["collector"].as_str().ok_or("Missing job collector")?;
    let directory = entrypoint
        .parent()
        .ok_or("Missing job directory")?
        .to_owned();
    let sha = revision(args, &directory)?;
    let revision = sha.clone().unwrap_or_default();
    let graph = plan.clone();
    let runtime = args.runtime.clone().ok_or("Missing job runtime")?;
    let (data, observed_at, failed, normalization) = tokio::task::spawn_blocking(move || {
        let (path, exit) = crate::commands::jobs::run(&directory, &graph, &revision, &runtime)?;
        let start = std::time::Instant::now();
        consume(&path, exit).map(|(data, observed, failed)| (data, observed, failed, start))
    })
    .await
    .map_err(|e| e.to_string())??;
    let report = local_report::report("junit", name, sha, observed_at, data)?;
    eprintln!(
        "scryr-job {}",
        serde_json::json!({"phase":"normalize","ms":normalization.elapsed().as_millis()})
    );
    let start = std::time::Instant::now();
    if let Err(error) = super::submit_collection(args, manifest, &report).await {
        if args.dry_run
            || error.starts_with("Scryr rejected")
            || error.starts_with("Scryr returned 4")
        {
            return Err(error);
        }
        // The server deduplicates identical reports by content fingerprint.
        // Preserve the original timestamp and run ID even if the reply was lost.
        eprintln!("Retrying report upload after {error}");
        super::submit_collection(args, manifest, &report).await?;
    }
    if !args.dry_run {
        eprintln!(
            "scryr-job {}",
            serde_json::json!({"phase":"submit","ms":start.elapsed().as_millis()})
        );
    }
    if failed {
        return Err("JUnit assertions failed".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn job_failure_needs_xml_evidence_and_never_leaves_stale_output() -> Result<(), String> {
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let path = temp.path().join("tests.xml");
        for (xml, exit, expected) in [
            ("broken", 0, None),
            ("<testsuite><testcase name='ok'/></testsuite>", 1, None),
            (
                "<testsuite><testcase name='ok'/></testsuite>",
                0,
                Some(false),
            ),
            (
                "<testsuite><testcase name='bad'><failure/></testcase></testsuite>",
                1,
                Some(true),
            ),
        ] {
            fs::write(&path, xml).map_err(|e| e.to_string())?;
            assert_eq!(
                consume(&path, exit).ok().map(|(_, _, failed)| failed),
                expected
            );
            assert!(!path.exists());
        }
        Ok(())
    }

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
