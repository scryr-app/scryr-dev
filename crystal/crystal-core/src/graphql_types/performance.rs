//! Load-test evidence shown on the Performance card.

use async_graphql::SimpleObject;
use serde::{Deserialize, Serialize};

/// Measured request performance and the strict upper bounds tested by k6.
#[derive(Clone, Debug, Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PerformanceMetrics {
    /// Actual HTTP requests per second during the run.
    pub requests_per_second: f64,
    /// 95th percentile of HTTP request duration, in milliseconds.
    pub p95_ms: f64,
    /// Configured upper bound for the 95th percentile, in milliseconds.
    pub p95_limit_ms: f64,
    /// Fraction of HTTP requests that failed.
    pub error_rate: f64,
    /// Configured upper bound for the fraction of failed requests.
    pub error_rate_limit: f64,
}

impl PerformanceMetrics {
    /// Check that an observation represents measured load and valid threshold values.
    pub(crate) fn validate(&self) -> Result<(), String> {
        if !self.requests_per_second.is_finite()
            || self.requests_per_second <= 0.0
            || !self.p95_ms.is_finite()
            || self.p95_ms < 0.0
            || !self.p95_limit_ms.is_finite()
            || self.p95_limit_ms <= 0.0
            || !(0.0..=1.0).contains(&self.error_rate)
            || !(0.0..=1.0).contains(&self.error_rate_limit)
            || self.error_rate_limit == 0.0
        {
            return Err("invalid performance measurements or threshold bounds".into());
        }
        Ok(())
    }
}

/// A declared load-test collection and its available evidence.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct PerformanceResult {
    /// Manifest collection name.
    pub name: String,
    /// Customer workflow tested by this collection.
    pub scenario: String,
    /// Environment targeted by the test.
    pub environment: String,
    /// Current revision result when available, or the newest matching result.
    pub result: Option<PerformanceObservation>,
}

/// Load-test results for an identified code revision.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct PerformanceObservation {
    /// Full Git hash of the tested revision.
    pub commit_sha: String,
    /// Time the test was observed.
    pub observed_at: String,
    /// Browser-safe link to the producing CI run, when available.
    pub report_url: Option<String>,
    /// Observed throughput, latency, error rate, and thresholds.
    #[graphql(flatten)]
    pub metrics: PerformanceMetrics,
}
