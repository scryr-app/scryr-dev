//! Manifest-configured test evidence shown on the Verification card.

use async_graphql::SimpleObject;
use serde::{Deserialize, Serialize};

/// One declared test collection and its latest available observation.
#[derive(SimpleObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationResult {
    /// Named collection for the suite.
    pub name: String,
    /// Outgoing connection that the suite verifies, when explicitly configured.
    pub connection: Option<String>,
    /// Latest observation, if a report was collected.
    pub result: Option<VerificationObservation>,
}

/// Test results and their provenance from a collected `JUnit` report.
#[derive(SimpleObject, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationObservation {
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
