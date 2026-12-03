//! Collect lint, type-check and test outcomes published by a runner.

use super::{local_report, submit_collection};
use crate::args::CollectArgs;
use crystal_core::reports::{HealthCheck, ReportData, is_full_commit_sha, validate_manifest_id};
use serde::Deserialize;
use serde_json::Value;
use std::{path::Path, time::SystemTime};

/// Summary of the configured checks for one source revision.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HealthReport {
    /// Individual tool or job outcomes.
    checks: Vec<HealthCheck>,
}

/// Read the runner summary and preserve the observation time across retries.
fn read_report(path: &str, directory: &Path) -> Result<(ReportData, SystemTime), String> {
    let (contents, modified) = local_report::read(path, directory, "Health")?;
    let summary: HealthReport = serde_json::from_str(&contents)
        .map_err(|error| format!("{}: {error}", directory.join(path).display()))?;
    Ok((
        ReportData::Health {
            checks: summary.checks,
        },
        modified,
    ))
}

/// Import current-revision check outcomes without running the tools.
pub(crate) async fn run_manifest(
    args: &CollectArgs,
    entrypoint: &Path,
    manifest: &Value,
    name: &str,
    path: Option<&str>,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let path = path.ok_or("Missing health reportPath")?.to_owned();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let commit_sha = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok())
        .filter(|sha| is_full_commit_sha(sha))
        .ok_or("Health collection requires a full Git commit in --git-commit-sha or GITHUB_SHA")?
        .to_ascii_lowercase();
    let (data, observed_at) = tokio::task::spawn_blocking(move || read_report(&path, &directory))
        .await
        .map_err(|error| error.to_string())??;
    let report = local_report::report("health", name, Some(commit_sha), observed_at, data)?;
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crystal_core::reports::{HealthCategory, HealthCheckStatus};
    use std::fs;

    #[test]
    fn health_preserves_failed_and_skipped_checks() -> Result<(), String> {
        let temp = tempfile::tempdir().map_err(|error| error.to_string())?;
        let directory = temp
            .path()
            .canonicalize()
            .map_err(|error| error.to_string())?;
        fs::write(
            directory.join("health.json"),
            r#"{"checks":[{"name":"ruff","category":"lint","status":"failed"},{"name":"ty","category":"type-check","status":"skipped"}]}"#,
        )
        .map_err(|error| error.to_string())?;
        let (data, observed_at) = read_report("health.json", &directory)?;
        let ReportData::Health { checks } = data else {
            return Err("unexpected report kind".into());
        };
        assert!(matches!(checks[0].category, HealthCategory::Lint));
        assert!(matches!(checks[0].status, HealthCheckStatus::Failed));
        assert!(matches!(checks[1].category, HealthCategory::TypeCheck));
        assert!(matches!(checks[1].status, HealthCheckStatus::Skipped));
        assert_eq!(read_report("health.json", &directory)?.1, observed_at);
        assert!(read_report("../health.json", &directory).is_err());
        Ok(())
    }
}
