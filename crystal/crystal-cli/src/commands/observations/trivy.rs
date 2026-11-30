//! Collect vulnerability findings from a manifest-declared Trivy code scan.

use super::{local_report, submit_collection};
use crate::args::CollectArgs;
use crystal_core::reports::{
    Report, ReportData, SecurityFinding, SecuritySeverity, is_full_commit_sha, validate_manifest_id,
};
use serde::Deserialize;
use serde_json::Value;
use std::{path::Path, time::SystemTime};

/// The fields used from Trivy's native JSON report.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct TrivyReport {
    /// Report format version.
    schema_version: u32,
    /// Kind of artifact analyzed by Trivy.
    artifact_type: String,
    /// Scan creation time in newer Trivy versions.
    created_at: Option<String>,
    /// Git metadata, when available.
    #[serde(default)]
    metadata: GitMetadata,
    /// Files or other targets covered by the scan.
    #[serde(default)]
    results: Vec<ScanResult>,
}

/// Git identity fields safe to carry into the recorded observation.
#[derive(Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct GitMetadata {
    /// Commit hash reported by the scanner.
    commit: Option<String>,
    /// Scanned branch, when available.
    branch: Option<String>,
}

/// Vulnerabilities reported for a scanned source target.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct ScanResult {
    /// Lockfile or other target path as named in the report.
    target: String,
    /// Reported vulnerabilities. Other scanner payloads are intentionally discarded.
    #[serde(default)]
    vulnerabilities: Vec<Vulnerability>,
}

/// Vulnerability fields selected from the untrusted source report.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Vulnerability {
    /// Advisory identifier.
    #[serde(rename = "VulnerabilityID")]
    id: String,
    /// Affected package.
    pkg_name: String,
    /// Affected version found in the target.
    installed_version: String,
    /// Suggested fixed version, when published.
    fixed_version: Option<String>,
    /// Reported severity.
    severity: String,
}

/// Preserve relative source paths and avoid uploading absolute paths or external URLs.
fn target_label(target: &str) -> String {
    if target.contains("://") {
        return "External target".into();
    }
    let target = target.trim().replace('\\', "/");
    let drive_prefix = target.as_bytes().get(1) == Some(&b':');
    if target.starts_with('/') || drive_prefix {
        return target.rsplit('/').next().unwrap_or(&target).to_owned();
    }
    target
}

/// Identify overlapping reports of the same advisory against one installed package.
fn finding_key(finding: &SecurityFinding) -> (&str, &str, &str, &str) {
    (
        &finding.target,
        &finding.id,
        &finding.package_name,
        &finding.installed_version,
    )
}

impl TrivyReport {
    /// Parse Trivy format v2, including scans with an empty result list.
    fn parse(json: &str) -> Result<Self, String> {
        let report: Self = serde_json::from_str(json)
            .map_err(|error| format!("Invalid Trivy JSON report: {error}"))?;
        if report.schema_version != 2
            || !matches!(report.artifact_type.as_str(), "repository" | "filesystem")
        {
            return Err("Expected a version 2 Trivy repository or filesystem report".into());
        }
        Ok(report)
    }

    /// Use scan metadata first and accept an explicitly supplied revision only when consistent.
    fn commit(&self, explicit: Option<&str>, ci: Option<&str>) -> Result<String, String> {
        let embedded = self
            .metadata
            .commit
            .as_deref()
            .filter(|value| !value.is_empty());
        if let (Some(embedded), Some(explicit)) = (embedded, explicit)
            && !embedded.eq_ignore_ascii_case(explicit)
        {
            return Err("Trivy Metadata.Commit does not match --git-commit-sha".into());
        }
        embedded
            .or(explicit)
            .or(ci)
            .filter(|sha| is_full_commit_sha(sha))
            .map(str::to_ascii_lowercase)
            .ok_or_else(|| "Trivy collection requires a full Git commit in Metadata.Commit, --git-commit-sha, or GITHUB_SHA".into())
    }

    /// Project comparable scanner findings without including the rest of the raw report.
    fn findings(self) -> Result<Vec<SecurityFinding>, String> {
        let mut findings = Vec::new();
        for result in self.results {
            let target = target_label(&result.target);
            for vulnerability in result.vulnerabilities {
                let severity = match vulnerability.severity.as_str() {
                    "UNKNOWN" => SecuritySeverity::Unknown,
                    "LOW" => SecuritySeverity::Low,
                    "MEDIUM" => SecuritySeverity::Medium,
                    "HIGH" => SecuritySeverity::High,
                    "CRITICAL" => SecuritySeverity::Critical,
                    _ => return Err("Invalid Trivy vulnerability severity".into()),
                };
                findings.push(SecurityFinding {
                    id: vulnerability.id,
                    target: target.clone(),
                    package_name: vulnerability.pkg_name,
                    installed_version: vulnerability.installed_version,
                    fixed_version: vulnerability
                        .fixed_version
                        .filter(|value| !value.trim().is_empty()),
                    severity,
                });
            }
        }
        // Keep the highest severity from overlapping results and prefer an available fix.
        findings.sort_unstable_by(|left, right| {
            finding_key(left)
                .cmp(&finding_key(right))
                .then_with(|| right.severity.cmp(&left.severity))
                .then_with(|| right.fixed_version.cmp(&left.fixed_version))
        });
        findings.dedup_by(|left, right| finding_key(left) == finding_key(right));
        Ok(findings)
    }
}

/// Import a vulnerability report without running a scanner in the CLI or server.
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
    let path = manifest["security"]["reportPath"]
        .as_str()
        .ok_or("Missing security reportPath")?
        .to_owned();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let (scan, modified) = tokio::task::spawn_blocking(move || {
        let (json, modified) = local_report::read(&path, &directory, "Trivy")?;
        Ok::<_, String>((TrivyReport::parse(&json)?, modified))
    })
    .await
    .map_err(|error| error.to_string())??;
    let commit_sha = scan.commit(
        args.common.git_commit_sha.as_deref(),
        std::env::var("GITHUB_SHA").ok().as_deref(),
    )?;
    let observed_at = match scan.created_at.as_deref() {
        Some(value) => value
            .parse()
            .map_err(|_| "Invalid Trivy CreatedAt timestamp")?,
        None => modified.into(),
    };
    let local_run_id = modified
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| "Trivy report modification time precedes the Unix epoch")?;
    let run = std::env::var("GITHUB_RUN_ID").ok();
    let report_url = run.as_deref().and_then(local_report::github_run_url);
    let report = Report {
        schema_version: 1,
        source: "trivy".into(),
        scope: name.into(),
        run_id: run.unwrap_or_else(|| format!("local:{}", local_run_id.as_nanos())),
        attempt: local_report::github_run_attempt()?,
        commit_sha: Some(commit_sha),
        branch: scan
            .metadata
            .branch
            .clone()
            .or_else(|| std::env::var("GITHUB_REF_NAME").ok()),
        observed_at,
        report_url,
        data: ReportData::Security {
            findings: scan.findings()?,
        },
    };
    report.validate()?;
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn trivy_findings_are_deduplicated_and_only_allowlisted_fields_are_kept() -> Result<(), String>
    {
        let report = json!({
            "SchemaVersion": 2,
            "ArtifactType": "repository",
            "Results": [{
                "Target": "map/package-lock.json",
                "Vulnerabilities": [
                    {"VulnerabilityID": "CVE-2000-0001", "PkgName": "example", "InstalledVersion": "1.0", "Severity": "HIGH"},
                    {"VulnerabilityID": "CVE-2000-0001", "PkgName": "example", "InstalledVersion": "1.0", "FixedVersion": "1.1", "Severity": "HIGH"}
                ],
                "Secrets": [{"Match":"private"}]
            }]
        });
        let findings = TrivyReport::parse(&report.to_string())?.findings()?;
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].target, "map/package-lock.json");
        assert_eq!(findings[0].severity, SecuritySeverity::High);
        assert_eq!(findings[0].fixed_version.as_deref(), Some("1.1"));
        assert_eq!(
            target_label("https://user:password@example.test/source"),
            "External target"
        );
        assert_eq!(
            target_label("/private/repo/map/package-lock.json"),
            "package-lock.json"
        );
        Ok(())
    }

    #[test]
    fn trivy_clean_scan_needs_valid_commit_attribution() -> Result<(), String> {
        let git_sha = "0123456789abcdef0123456789abcdef01234567";
        let report = json!({
            "SchemaVersion": 2,
            "ArtifactType": "repository",
            "Metadata": {"Commit": git_sha}
        });
        let scan = TrivyReport::parse(&report.to_string())?;
        assert_eq!(scan.commit(None, None)?, git_sha);
        assert!(scan.commit(Some(&"f".repeat(40)), None).is_err());
        assert!(scan.findings()?.is_empty());
        let scan = TrivyReport::parse(r#"{"SchemaVersion":2,"ArtifactType":"filesystem"}"#)?;
        assert_eq!(scan.commit(None, Some(git_sha))?, git_sha);
        assert!(scan.commit(None, None).is_err());
        assert!(scan.commit(Some("abc123"), None).is_err());
        assert!(TrivyReport::parse(r#"{"SchemaVersion":2}"#).is_err());
        Ok(())
    }
}
