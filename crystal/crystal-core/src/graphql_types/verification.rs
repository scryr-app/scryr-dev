//! Manifest-configured test evidence shown on the Verification card.

use async_graphql::SimpleObject;
use serde::{Deserialize, Serialize};

/// One declared test collector and its observation for the diagram commit.
#[derive(SimpleObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationResult {
    /// Named collector for the suite.
    pub name: String,
    /// Outgoing connection that the suite verifies, when explicitly configured.
    pub connection: Option<String>,
    /// Latest observation for the diagram commit, when collected.
    pub result: Option<Box<VerificationObservation>>,
}

/// Test results and their provenance from a collected `JUnit` report.
#[derive(SimpleObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationObservation {
    /// Individual cases when the collector provided detailed results.
    #[serde(default)]
    pub cases: Vec<VerificationCase>,
    /// Number of passing tests.
    pub passing: i32,
    /// Number of assertion failures.
    pub failing: i32,
    /// Number of test execution errors.
    pub errors: i32,
    /// Number of skipped tests.
    pub skipped: i32,
    /// Git commit tested, if supplied at collection time.
    pub commit_sha: Option<String>,
    /// Source observation time in RFC 3339 format.
    pub observed_at: String,
    /// Link back to the run or report, when available.
    pub report_url: Option<String>,
}

/// A runner-reported test and its outcome within a suite.
#[derive(Clone, Debug, SimpleObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VerificationCase {
    /// Test case title from the runner.
    pub name: String,
    /// Group or class containing this test.
    pub suite: String,
    /// Source file path relative to the repository root, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_path: Option<String>,
    /// Normalized outcome: passed, failed, error, or skipped.
    pub status: String,
    /// Elapsed seconds when provided by the runner.
    pub duration_seconds: Option<f64>,
    /// Short runner output excerpt, when included in the `JUnit` report.
    #[serde(default)]
    pub output: Option<String>,
}
