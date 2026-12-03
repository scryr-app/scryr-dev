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
    /// Severity assigned by the advisory provider.
    pub severity: SecuritySeverity,
}

/// A declared security collection and its available evidence.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SecurityResult {
    /// Manifest collection name.
    pub name: String,
    /// Current revision report when available, or the newest available report.
    pub result: Option<SecurityObservation>,
}

/// Vulnerability scan results for an identified code revision.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SecurityObservation {
    /// Full Git hash of the scanned revision.
    pub commit_sha: String,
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
