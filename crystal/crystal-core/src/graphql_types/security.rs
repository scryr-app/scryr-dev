//! Source vulnerability evidence shown on the Security card.
#![allow(clippy::unused_async_trait_impl)] // async-graphql enum derives require async.

use async_graphql::{Enum, SimpleObject};
use serde::{Deserialize, Serialize};

/// Severity reported by the vulnerability scanner, ordered by priority.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum SecuritySeverity {
    /// No severity was assigned.
    Unknown,
    /// Low severity.
    Low,
    /// Medium severity.
    Medium,
    /// High severity.
    High,
    /// Critical severity.
    Critical,
}

/// One vulnerable package in a scanned dependency file.
#[derive(Clone, Debug, Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SecurityFinding {
    /// Vulnerability identifier from the advisory provider.
    pub id: String,
    /// Dependency file or scan target where the package was found.
    pub target: String,
    /// Affected package name.
    pub package_name: String,
    /// Vulnerable version identified by the scanner.
    pub installed_version: String,
    /// Fixed version or versions, when supplied by the provider.
    pub fixed_version: Option<String>,
    /// Version range reported when an installed version is unavailable.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affected_versions: Option<String>,
    /// Finding description from the scanner or advisory.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// Severity assigned by the advisory provider.
    pub severity: SecuritySeverity,
}

/// A declared security collector and its available evidence.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SecurityResult {
    /// Manifest collector name.
    pub name: String,
    /// Scanner or GitHub alert stream.
    pub source: String,
    /// Current revision report when available, or the newest available report.
    pub result: Option<SecurityObservation>,
}

/// Vulnerability scan results for an identified code revision.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SecurityObservation {
    /// Immutable download identifier when the collector retained the original report.
    pub raw_report_id: Option<String>,
    /// Full Git hash for revision-bound scans; GitHub alert snapshots are repository-wide.
    pub commit_sha: Option<String>,
    /// Time the scan was observed.
    pub observed_at: String,
    /// Browser-safe link to the producing CI run, when available.
    pub report_url: Option<String>,
    /// Scanner-reported input label, even when there were no findings.
    pub target: Option<String>,
    /// Immutable scanned image identity, when known.
    pub image_digest: Option<String>,
    /// Findings from the completed scan, possibly empty.
    pub findings: Vec<SecurityFinding>,
}
