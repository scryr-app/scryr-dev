//! Versioned operational observations, independent of manifest generation.
#![allow(clippy::unused_async_trait_impl)] // async-graphql enum derives require async.
pub use crate::graphql_types::{
    PerformanceMetrics, SecurityFinding, SecuritySeverity, VerificationCase,
};
use async_graphql::{Enum, SimpleObject};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

/// Resolve the report source for a manifest-declared security collector.
#[must_use]
pub fn security_collector_source(collector: &Value) -> Option<&'static str> {
    match collector["provider"].as_str()? {
        "trivy" => Some("trivy"),
        "sarif" => Some("sarif"),
        "cyclonedx" => Some("cyclonedx"),
        "spdx" => Some("spdx"),
        "github-vulnerabilities" => match collector["githubAlerts"].as_str() {
            None | Some("dependabot") => Some("github-dependabot"),
            Some("code-scanning") => Some("github-code-scanning"),
            _ => None,
        },
        _ => None,
    }
}

/// Detailed reports must agree with their aggregate counts.
fn validate_cases(cases: &[VerificationCase], expected: [u64; 4]) -> Result<(), String> {
    if cases.is_empty() {
        return Ok(());
    }
    let mut counts = [0; 4];
    for case in cases {
        let bucket = match case.status.as_str() {
            "passed" => 0,
            "failed" => 1,
            "error" => 2,
            "skipped" => 3,
            _ => return Err("invalid test case status".into()),
        };
        if case
            .duration_seconds
            .is_some_and(|seconds| !seconds.is_finite() || seconds < 0.0)
        {
            return Err("invalid test case duration".into());
        }
        if case.source_path.as_deref().is_some_and(|path| {
            path.len() > 4096
                || path.contains(['\\', ':', '\0', '\r', '\n'])
                || path.split('/').any(|part| matches!(part, "" | "." | ".."))
        }) {
            return Err("invalid test source path".into());
        }
        counts[bucket] += 1;
    }
    if counts != expected {
        return Err("test case outcomes must match aggregate counts".into());
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
/// One immutable, retry-stable operational observation.
pub struct Report {
    /// Wire schema version; currently one.
    pub schema_version: u32,
    /// Collector or artifact format.
    pub source: String,
    /// Independent suite, path or environment identity.
    pub scope: String,
    /// Stable provider run or snapshot identity.
    pub run_id: String,
    /// Run attempt, starting at one.
    pub attempt: u32,
    /// Commit associated with the observation, when known.
    pub commit_sha: Option<String>,
    /// Branch associated with the observation, when known.
    pub branch: Option<String>,
    /// Source completion or snapshot time, independent of delivery time.
    pub observed_at: DateTime<Utc>,
    /// Optional human-readable report location.
    pub report_url: Option<String>,
    /// Typed observed values.
    pub data: ReportData,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
/// Validated payloads supported by operational reporting.
pub enum ReportData {
    /// GitHub build, release, deployment, and workflow-published evidence.
    Delivery {
        /// Typed collection snapshot.
        snapshot: Box<crate::delivery::DeliverySnapshot>,
    },
    /// Results from one complete test scope.
    Tests {
        /// Successful test cases.
        passing: u64,
        /// Test cases with assertion failures.
        failing: u64,
        /// Test cases with execution errors.
        errors: u64,
        /// Test cases not executed.
        skipped: u64,
        /// Case-level evidence from runners that include individual test results.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        cases: Vec<VerificationCase>,
        /// Cumulative testcase duration in seconds.
        duration: f64,
    },
    /// Line coverage for one source scope.
    Coverage {
        /// Executable source lines covered.
        covered: u64,
        /// Total executable source lines.
        total: u64,
    },
    /// Complete dependency security snapshot.
    Dependencies {
        /// Provider owner/repository name.
        repository: String,
        /// Exact dependency manifest path returned by the provider.
        #[serde(alias = "manifest_path")]
        manifest_path: String,
        /// Complete path-scoped security snapshot, including resolved alerts.
        alerts: Vec<DependencyAlert>,
    },
    /// Source vulnerability scan for a specific Git commit.
    Security {
        /// Original scanner JSON, or the scoped provider alerts for a repository snapshot.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        raw_report: Option<String>,
        /// Findings from the completed scan, possibly empty.
        findings: Vec<SecurityFinding>,
        /// Scanner-reported input label, including on scans with no findings.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        target: Option<String>,
        /// Immutable image identity when explicitly provided by the scanner.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        image_digest: Option<String>,
    },
    /// HTTP load test for a specific customer workflow and environment.
    Performance {
        /// Workflow tested.
        scenario: String,
        /// Environment targeted by the test.
        environment: String,
        /// Measured request performance and corresponding thresholds.
        metrics: PerformanceMetrics,
    },
    /// A named live metrics collection for a bounded time window.
    Metrics {
        /// Target environment.
        environment: String,
        /// Digest of the authored collector configuration.
        configuration_id: String,
        /// Start of the window as epoch seconds.
        window_start: f64,
        /// End of the window as epoch seconds.
        window_end: f64,
        /// Distance between query evaluations in seconds.
        step_seconds: u32,
        /// Results of the configured range queries.
        series: Vec<crate::metrics::MetricSeries>,
    },
    /// CI lint, type-check, and test check outcomes for a Git revision.
    Health {
        /// Checks completed or skipped in this collection.
        checks: Vec<HealthCheck>,
    },
    /// Public values and secret names from one configuration layer.
    Settings {
        /// Target environment of this configuration.
        environment: String,
        /// Allowlisted values keyed by name at the source layer.
        variables: BTreeMap<String, String>,
        /// Secret references expressed as environment variable names only.
        secrets: Vec<String>,
    },
    /// Presence of configured secret names in a single runner environment.
    SecretPresence {
        /// Environment checked by the runner.
        environment: String,
        /// Names and availability only.
        requirements: Vec<SecretPresence>,
    },
    /// One environment deployment observation.
    Deployment {
        /// Target deployment environment; matches the scope.
        environment: String,
        /// Observed deployment state.
        status: String,
        /// Deployed version or commit identifier.
        version: String,
    },
}
/// Category of CI check.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum HealthCategory {
    /// Linter.
    Lint,
    /// Static type checker.
    TypeCheck,
    /// Test runner.
    Test,
}

/// Result reported by the check runner.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum HealthCheckStatus {
    /// Check succeeded.
    Passed,
    /// Check failed.
    Failed,
    /// Check did not run.
    Skipped,
}

/// One check result, without command output.
#[derive(Clone, Debug, Deserialize, Serialize, SimpleObject)]
#[serde(deny_unknown_fields)]
pub struct HealthCheck {
    /// Stable label for the check.
    pub name: String,
    /// Kind of check.
    pub category: HealthCategory,
    /// Outcome from the runner.
    pub status: HealthCheckStatus,
}

/// Availability of a declared secret.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SecretStatus {
    /// Set in the checked environment.
    Available,
    /// Missing in the checked environment.
    Missing,
    /// No applicable observation was found.
    Unknown,
}

/// Stored availability evidence for a secret name.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SecretPresence {
    /// Environment variable name.
    pub name: String,
    /// Availability recorded by the runner.
    pub status: SecretStatus,
}

/// Whether the identifier is an ASCII environment variable name.
#[must_use]
pub fn is_secret_name(name: &str) -> bool {
    name.len() <= 256
        && name.starts_with(|c: char| c == '_' || c.is_ascii_alphabetic())
        && name
            .bytes()
            .all(|byte| byte == b'_' || byte.is_ascii_alphanumeric())
}

/// Whether the name is a bounded environment slug.
#[must_use]
pub fn is_secret_environment(environment: &str) -> bool {
    environment.len() <= 128
        && environment.starts_with(|c: char| c.is_ascii_alphanumeric())
        && environment
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
/// A dependency security finding from a complete provider snapshot.
pub struct DependencyAlert {
    /// Repository-scoped provider alert identity.
    pub number: u64,
    /// Affected package name.
    pub package: String,
    /// Package ecosystem.
    pub ecosystem: String,
    /// Exact dependency manifest path returned by the provider.
    pub manifest_path: String,
    /// Provider severity: low, medium, high or critical.
    pub severity: String,
    /// Provider state: open, fixed, dismissed or `auto_dismissed`.
    pub state: String,
    /// Provider alert URL.
    pub url: String,
}
impl Report {
    /// Stable report category used in storage and map cards.
    #[must_use]
    pub const fn kind(&self) -> &'static str {
        match self.data {
            ReportData::Delivery { .. } => "delivery",
            ReportData::Tests { .. } => "tests",
            ReportData::Coverage { .. } => "coverage",
            ReportData::Dependencies { .. } => "dependencies",
            ReportData::Deployment { .. } => "deployment",
            ReportData::Security { .. } => "security",
            ReportData::Performance { .. } => "performance",
            ReportData::Metrics { .. } => "metrics",
            ReportData::Health { .. } => "health",
            ReportData::Settings { .. } => "settings",
            ReportData::SecretPresence { .. } => "secretPresence",
        }
    }
    /// Validate the version, identities, counts and provider states.
    /// # Errors
    /// Returns a descriptive error for invalid observations.
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1
            || self.attempt == 0
            || [&self.scope, &self.source, &self.run_id]
                .iter()
                .any(|s| s.trim().is_empty() || s.len() > 256)
        {
            return Err(
                "report requires version 1, nonempty source/scope/runId and positive attempt"
                    .into(),
            );
        }
        if self
            .report_url
            .as_ref()
            .is_some_and(|s| !s.starts_with("https://") && !s.starts_with("http://"))
        {
            return Err("invalid report URL".into());
        }
        match &self.data {
            ReportData::Delivery { snapshot } => {
                snapshot.validate()?;
                if snapshot.observed_at != self.observed_at {
                    return Err("delivery report time must match its snapshot".into());
                }
            }
            ReportData::Tests {
                duration,
                cases,
                passing,
                failing,
                errors,
                skipped,
            } => {
                if !duration.is_finite()
                    || *duration < 0.0
                    || passing
                        .checked_add(*failing)
                        .and_then(|n| n.checked_add(*errors))
                        .and_then(|n| n.checked_add(*skipped))
                        .is_none()
                {
                    return Err("invalid test counts or duration".into());
                }
                validate_cases(cases, [*passing, *failing, *errors, *skipped])?;
            }
            ReportData::Coverage { covered, total } => {
                if covered > total {
                    return Err("covered must not exceed total".into());
                }
            }
            ReportData::Dependencies {
                repository,
                manifest_path,
                alerts,
            } => {
                Self::validate_dependencies(repository, manifest_path, alerts)?;
            }
            ReportData::Security {
                findings,
                target,
                image_digest,
                raw_report,
            } => self.validate_security(
                findings,
                target.as_deref(),
                image_digest.as_deref(),
                raw_report.as_deref(),
            )?,
            ReportData::Performance {
                scenario,
                environment,
                metrics,
            } => self.validate_performance(scenario, environment, metrics)?,
            ReportData::Metrics { .. } => self.validate_metrics()?,
            ReportData::Health { checks } => self.validate_health(checks)?,
            ReportData::Settings {
                environment,
                variables,
                secrets,
            } => self.validate_settings(environment, variables, secrets)?,
            ReportData::SecretPresence {
                environment,
                requirements,
            } => {
                self.validate_secret_presence(environment, requirements)?;
            }
            ReportData::Deployment {
                environment,
                status,
                version,
            } => self.validate_deployment(environment, status, version)?,
        }
        Ok(())
    }
    fn validate_metrics(&self) -> Result<(), String> {
        let ReportData::Metrics {
            environment,
            configuration_id,
            window_start,
            window_end,
            step_seconds,
            series,
        } = &self.data
        else {
            return Err("expected a metrics report".into());
        };
        if self.source != "prometheus"
            || self
                .commit_sha
                .as_deref()
                .is_some_and(|sha| !is_full_commit_sha(sha))
            || environment.trim().is_empty()
            || environment.len() > 128
            || configuration_id.len() != 64
            || !configuration_id
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit())
        {
            return Err("invalid metrics report source, environment, or configuration".into());
        }
        crate::metrics::validate_series(*window_start, *window_end, *step_seconds, series)
    }

    fn validate_settings(
        &self,
        environment: &str,
        variables: &BTreeMap<String, String>,
        secrets: &[String],
    ) -> Result<(), String> {
        let mut names = HashSet::new();
        if self.source != "settings"
            || !is_secret_environment(environment)
            || variables.len() > 256
            || secrets.len() > 256
            || secrets
                .iter()
                .any(|name| !is_secret_name(name) || !names.insert(name))
            || variables.iter().any(|(name, value)| {
                !is_secret_name(name) || names.contains(name) || value.len() > 4096
            })
        {
            return Err("invalid settings report".into());
        }
        Ok(())
    }

    fn validate_deployment(
        &self,
        environment: &str,
        status: &str,
        version: &str,
    ) -> Result<(), String> {
        if environment != self.scope
            || version.is_empty()
            || !matches!(
                status,
                "pending" | "in_progress" | "success" | "failure" | "inactive"
            )
        {
            return Err(
                "deployment requires matching environment scope, version and valid status".into(),
            );
        }
        Ok(())
    }

    fn validate_dependencies(
        repository: &str,
        manifest_path: &str,
        alerts: &[DependencyAlert],
    ) -> Result<(), String> {
        if repository.split('/').count() != 2 || manifest_path.is_empty() {
            return Err("repository and manifest path are required".into());
        }
        let mut ids = std::collections::HashSet::new();
        for a in alerts {
            if !ids.insert(a.number)
                || a.package.is_empty()
                || a.manifest_path != manifest_path
                || !matches!(
                    a.state.as_str(),
                    "open" | "fixed" | "dismissed" | "auto_dismissed"
                )
                || !matches!(a.severity.as_str(), "low" | "medium" | "high" | "critical")
            {
                return Err("invalid or duplicate dependency alert".into());
            }
        }
        Ok(())
    }

    fn validate_health(&self, checks: &[HealthCheck]) -> Result<(), String> {
        let mut identities = HashSet::new();
        if self.source != "health"
            || !self.commit_sha.as_deref().is_some_and(is_full_commit_sha)
            || checks.is_empty()
            || checks.len() > 256
            || checks.iter().any(|check| {
                check.name.trim().is_empty()
                    || check.name.len() > 128
                    || !identities.insert((check.category, check.name.as_str()))
            })
        {
            return Err(
                "health reports require a full Git commit hash and unique named checks".into(),
            );
        }
        Ok(())
    }

    fn validate_secret_presence(
        &self,
        environment: &str,
        requirements: &[SecretPresence],
    ) -> Result<(), String> {
        let mut names = HashSet::new();
        if self.source != "secret-presence"
            || !is_secret_environment(environment)
            || self.report_url.is_some()
            || requirements.is_empty()
            || requirements.len() > 256
            || requirements.iter().any(|entry| {
                !is_secret_name(&entry.name)
                    || !names.insert(entry.name.as_str())
                    || entry.status == SecretStatus::Unknown
            })
        {
            return Err("secret presence reports require an environment and unique names with observed availability".into());
        }
        Ok(())
    }

    fn validate_performance(
        &self,
        scenario: &str,
        environment: &str,
        metrics: &PerformanceMetrics,
    ) -> Result<(), String> {
        if self.source != "k6"
            || !self.commit_sha.as_deref().is_some_and(is_full_commit_sha)
            || [scenario, environment]
                .into_iter()
                .any(|value| value.trim().is_empty() || value.chars().count() > 256)
        {
            return Err(
                "performance reports require k6, a full Git commit hash, a scenario, and an environment".into(),
            );
        }
        metrics.validate()
    }

    fn validate_security(
        &self,
        findings: &[SecurityFinding],
        target: Option<&str>,
        image_digest: Option<&str>,
        raw_report: Option<&str>,
    ) -> Result<(), String> {
        if let Some(raw) = raw_report {
            if raw.len() > 20_000_000 {
                return Err("raw report exceeds 20 MB".into());
            }
            serde_json::from_str::<serde::de::IgnoredAny>(raw)
                .map_err(|_| "invalid raw report JSON")?;
        }
        if target.is_some_and(|target| {
            target.trim().is_empty() || target.len() > 512 || target.chars().any(char::is_control)
        }) || image_digest.is_some_and(|digest| {
            !digest.strip_prefix("sha256:").is_some_and(|hex| {
                hex.len() == 64 && hex.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        }) {
            return Err("invalid scan target or image digest".into());
        }
        match self.source.as_str() {
            "github-dependabot" | "github-code-scanning" if self.commit_sha.is_none() => {}
            "trivy" | "sarif" | "cyclonedx" | "spdx"
                if self.commit_sha.as_deref().is_some_and(is_full_commit_sha) => {}
            _ => return Err("invalid security provider or revision".into()),
        }
        let mut identities = std::collections::HashSet::new();
        for finding in findings {
            if [finding.id.as_str(), finding.target.as_str()]
                .iter()
                .any(|value| value.trim().is_empty())
                || (self.source == "trivy"
                    && [
                        finding.package_name.as_str(),
                        finding.installed_version.as_str(),
                    ]
                    .iter()
                    .any(|value| value.trim().is_empty()))
                || !identities.insert((
                    &finding.target,
                    &finding.id,
                    &finding.package_name,
                    &finding.installed_version,
                ))
            {
                return Err("invalid or duplicate security finding".into());
            }
        }
        Ok(())
    }

    /// Project values onto existing manifest summary fields.
    #[must_use]
    #[allow(clippy::cast_precision_loss)] // Percentages are approximate display values.
    pub fn summary(&self) -> Value {
        match &self.data {
            ReportData::Tests {
                passing,
                failing,
                errors,
                skipped,
                duration,
                ..
            } => {
                json!({"total":passing+failing+errors+skipped,"passing":passing,"failing":failing,"errors":errors,"skipped":skipped,"executionTime":duration,"lastRun":self.observed_at})
            }
            ReportData::Coverage { covered, total } => {
                json!({"coverage":if *total == 0 {None} else {Some(*covered as f64 / *total as f64 * 100.0)}})
            }
            ReportData::Dependencies { alerts, .. } => {
                let open: Vec<_> = alerts.iter().filter(|a| a.state == "open").collect();
                let packages: std::collections::HashSet<_> = open
                    .iter()
                    .map(|a| (&a.ecosystem, &a.package, &a.manifest_path))
                    .collect();
                let severity = open
                    .iter()
                    .map(|a| a.severity.as_str())
                    .max_by_key(|s| match *s {
                        "critical" => 4,
                        "high" => 3,
                        "medium" => 2,
                        _ => 1,
                    });
                json!({"vulnerableDeps":packages.len(),"openAlerts":open.len(),"maxSeverity":severity})
            }
            ReportData::Deployment { .. }
            | ReportData::Delivery { .. }
            | ReportData::Security { .. }
            | ReportData::Performance { .. }
            | ReportData::Metrics { .. }
            | ReportData::Health { .. }
            | ReportData::Settings { .. }
            | ReportData::SecretPresence { .. } => json!({}),
        }
    }
}

/// Check for a full hexadecimal Git SHA-1 or SHA-256 object ID.
#[must_use]
pub fn is_full_commit_sha(value: &str) -> bool {
    matches!(value.len(), 40 | 64) && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// Validate an explicit identity that is stable across source edits.
/// # Errors
/// Rejects empty, oversized or malformed identifiers.
pub fn validate_manifest_id(manifest_id: &str) -> Result<(), String> {
    if manifest_id.is_empty()
        || manifest_id.len() > 256
        || !manifest_id.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !manifest_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._:/-".contains(c))
    {
        return Err("manifestId must be a stable identifier of 1 to 256 characters".into());
    }
    Ok(())
}
