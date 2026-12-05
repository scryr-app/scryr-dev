//! Import vulnerability scan reports and repository-level GitHub alerts.
#![allow(clippy::missing_docs_in_private_items)]

mod formats;

use super::{gh::GitHub, local_report, submit_collection};
use crate::args::CollectArgs;
use crystal_core::{
    delivery::GitHubRepository,
    reports::{ReportData, SecurityFinding, SecuritySeverity, is_full_commit_sha},
};
use serde::Deserialize;
use serde_json::Value;
use std::{path::Path, time::SystemTime};

pub(super) fn text(value: &Value) -> Option<&str> {
    value.as_str().map(str::trim).filter(|s| !s.is_empty())
}

pub(super) fn items(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

fn severity(value: &str) -> SecuritySeverity {
    match value.to_ascii_lowercase().as_str() {
        "critical" => SecuritySeverity::Critical,
        "high" | "error" => SecuritySeverity::High,
        "medium" | "moderate" | "warning" => SecuritySeverity::Medium,
        "low" | "note" => SecuritySeverity::Low,
        _ => SecuritySeverity::Unknown,
    }
}

fn target(value: &str) -> String {
    let safe = value.trim().replace('\\', "/");
    if safe.starts_with('/') || safe.contains("://") || safe.as_bytes().get(1) == Some(&b':') {
        return safe
            .rsplit('/')
            .next()
            .filter(|v| !v.is_empty())
            .unwrap_or("Scan target")
            .into();
    }
    safe
}

fn finding(id: &str, location: &str) -> SecurityFinding {
    SecurityFinding {
        id: id.into(),
        target: target(location),
        package_name: String::new(),
        installed_version: String::new(),
        fixed_version: None,
        affected_versions: None,
        message: None,
        severity: SecuritySeverity::Unknown,
    }
}

fn report_data(
    mut findings: Vec<SecurityFinding>,
    target: Option<String>,
    raw: String,
) -> ReportData {
    fn key(finding: &SecurityFinding) -> (&str, &str, &str, &str) {
        (
            &finding.target,
            &finding.id,
            &finding.package_name,
            &finding.installed_version,
        )
    }
    findings.sort_by(|left, right| {
        key(left)
            .cmp(&key(right))
            .then_with(|| right.severity.cmp(&left.severity))
    });
    findings.dedup_by(|left, right| key(left) == key(right));
    ReportData::Security {
        raw_report: Some(raw),
        findings,
        target,
        image_digest: None,
    }
}

/// Collect evidence from a local standards-based scan.
pub(crate) async fn run_file(
    args: &CollectArgs,
    entrypoint: &Path,
    manifest_id: &str,
    name: &str,
    source: &str,
    path: &str,
) -> Result<(), String> {
    let commit = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok())
        .filter(|value| is_full_commit_sha(value))
        .ok_or("Pass the scanned revision with --git-commit-sha or GITHUB_SHA")?;
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let format = source.to_owned();
    let path = path.to_owned();
    let (findings, modified, raw) = tokio::task::spawn_blocking(move || {
        let (content, modified) = local_report::read(&path, &directory, &format)?;
        let json: Value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
        Ok::<_, String>((formats::parse(&format, &json, &content)?, modified, content))
    })
    .await
    .map_err(|e| e.to_string())??;
    let report = local_report::report(
        source,
        name,
        Some(commit.to_ascii_lowercase()),
        modified,
        report_data(findings, None, raw),
    )?;
    submit_collection(args, manifest_id, &report).await
}

/// Select the alert stream independently of repository and credential settings.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum GitHubAlerts {
    #[default]
    Dependabot,
    CodeScanning,
}

impl GitHubAlerts {
    const fn endpoint(self) -> &'static str {
        match self {
            Self::Dependabot => "dependabot",
            Self::CodeScanning => "code-scanning",
        }
    }

    const fn source(self) -> &'static str {
        match self {
            Self::Dependabot => "github-dependabot",
            Self::CodeScanning => "github-code-scanning",
        }
    }

    fn finding(self, alert: &Value, path: Option<&str>) -> Result<Option<SecurityFinding>, String> {
        let matches_path = |location: &str| {
            path.is_none_or(|p| {
                location == p
                    || location
                        .strip_prefix(p)
                        .is_some_and(|rest| rest.starts_with('/'))
            })
        };
        if alert["state"] != "open" {
            return Ok(None);
        }
        let number = alert["number"]
            .as_u64()
            .ok_or("GitHub alert has no number")?;
        match self {
            Self::Dependabot => {
                let dependency = &alert["dependency"];
                let advisory = &alert["security_advisory"];
                let vulnerability = &alert["security_vulnerability"];
                let location = text(&dependency["manifest_path"])
                    .ok_or("Dependabot alert has no manifest path")?;
                if !matches_path(location) {
                    return Ok(None);
                }
                let id = text(&advisory["cve_id"])
                    .or_else(|| text(&advisory["ghsa_id"]))
                    .ok_or("Dependabot alert has no advisory ID")?;
                let mut row = finding(id, location);
                row.package_name = text(&dependency["package"]["name"])
                    .unwrap_or_default()
                    .into();
                row.severity = severity(
                    text(&vulnerability["severity"])
                        .or_else(|| text(&advisory["severity"]))
                        .unwrap_or_default(),
                );
                row.affected_versions =
                    text(&vulnerability["vulnerable_version_range"]).map(str::to_owned);
                row.fixed_version =
                    text(&vulnerability["first_patched_version"]["identifier"]).map(str::to_owned);
                row.message = text(&advisory["summary"]).map(str::to_owned);
                Ok(Some(row))
            }
            Self::CodeScanning => {
                let rule = &alert["rule"];
                let location = &alert["most_recent_instance"]["location"];
                let path_value = text(&location["path"]).unwrap_or_default();
                if !matches_path(path_value) {
                    return Ok(None);
                }
                let id = text(&rule["id"]).ok_or("Code scanning alert has no rule ID")?;
                let mut row = finding(
                    id,
                    if path_value.is_empty() {
                        "Repository"
                    } else {
                        path_value
                    },
                );
                row.target = if let Some(line) = location["start_line"].as_u64() {
                    format!("{}:{line} (alert #{number})", row.target)
                } else {
                    format!("{} (alert #{number})", row.target)
                };
                row.severity = severity(
                    text(&rule["security_severity_level"])
                        .or_else(|| text(&rule["severity"]))
                        .unwrap_or_default(),
                );
                row.message = text(&alert["most_recent_instance"]["message"]["text"])
                    .or_else(|| text(&rule["description"]))
                    .map(str::to_owned);
                Ok(Some(row))
            }
        }
    }
}

/// Pull open repository alerts. They are not attributed to a particular Git commit.
pub(crate) async fn run_github(
    args: &CollectArgs,
    manifest_id: &str,
    name: &str,
    repository: GitHubRepository,
    stream: GitHubAlerts,
    path: Option<&str>,
    token_env: Option<&str>,
) -> Result<(), String> {
    repository.validate()?;
    let path = path.map(|value| value.trim_matches('/').to_owned());
    let api = GitHub::new(repository.host.clone(), token_env)?;
    let target = format!("{}/{}", repository.owner, repository.name);
    let endpoint = format!(
        "repos/{target}/{}/alerts?state=open&per_page=100",
        stream.endpoint()
    );
    let (findings, raw) = tokio::task::spawn_blocking(move || {
        const LIMIT: u32 = 1000;
        let alerts = api.cursor_list(&endpoint)?;
        if alerts.len() > LIMIT as usize {
            return Err("GitHub alert collection exceeded 1000 alerts; no report recorded".into());
        }
        let mut findings = Vec::new();
        let mut included = Vec::new();
        for alert in alerts {
            if let Some(row) = stream.finding(&alert, path.as_deref())? {
                findings.push(row);
                included.push(alert);
            }
        }
        Ok::<_, String>((
            findings,
            serde_json::to_string(&included).map_err(|e| e.to_string())?,
        ))
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut report = local_report::report(
        stream.source(),
        name,
        None,
        SystemTime::now(),
        report_data(findings, Some(target.clone()), raw),
    )?;
    report.report_url = Some(format!(
        "https://{}/{target}/security/{}",
        repository.host,
        stream.endpoint()
    ));
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn github_scopes_alerts_without_fabricating_installed_versions() -> Result<(), String> {
        let fixture = json!({
            "number": 7, "state":"open",
            "dependency":{"manifest_path":"api/uv.lock","package":{"name":"example"}},
            "security_advisory":{"cve_id":"CVE-2026-1234","severity":"high"},
            "security_vulnerability":{"vulnerable_version_range":"< 1.2","first_patched_version":{"identifier":"1.2"}}
        });
        let row = GitHubAlerts::Dependabot
            .finding(&fixture, Some("api"))?
            .ok_or("Missing alert")?;
        assert_eq!(row.fixed_version.as_deref(), Some("1.2"));
        assert_eq!(row.affected_versions.as_deref(), Some("< 1.2"));
        assert_eq!(row.installed_version, "");
        assert!(
            GitHubAlerts::Dependabot
                .finding(&fixture, Some("ap"))?
                .is_none()
        );

        let fixture = json!({
            "number": 8, "state":"open", "rule":{"id":"js/rule","security_severity_level":"critical"},
            "most_recent_instance":{"location":{"path":"web/src/app.ts","start_line":42},"message":{"text":"Finding"}}
        });
        let row = GitHubAlerts::CodeScanning
            .finding(&fixture, Some("web"))?
            .ok_or("Missing alert")?;
        assert_eq!(row.target, "web/src/app.ts:42 (alert #8)");
        assert_eq!(row.severity, SecuritySeverity::Critical);
        Ok(())
    }
}
