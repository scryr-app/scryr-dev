//! Collect two HTTP performance thresholds from a k6 end-of-test summary.

use super::{local_report, submit_collection};
use crate::args::CollectArgs;
use crystal_core::reports::{
    PerformanceMetrics, Report, ReportData, is_full_commit_sha, validate_manifest_id,
};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap, path::Path, time::SystemTime};

/// Metrics from the default `handleSummary(data)` input.
#[derive(Deserialize)]
struct Summary {
    /// Complete aggregate metrics, including any tagged metrics with thresholds.
    metrics: BTreeMap<String, Metric>,
}

/// The numeric observations and threshold evaluations for one metric.
#[derive(Deserialize)]
struct Metric {
    /// Values reported in native units (milliseconds for HTTP duration).
    values: BTreeMap<String, f64>,
    /// Threshold expressions keyed by source text, with their evaluated results.
    #[serde(default)]
    thresholds: BTreeMap<String, Threshold>,
}

/// Evaluation of an individual k6 threshold.
#[derive(Deserialize)]
struct Threshold {
    /// Whether k6 considered the threshold satisfied.
    ok: bool,
}

impl Metric {
    /// Read one named statistic, without substituting a default for missing evidence.
    fn value(&self, metric: &str, statistic: &str) -> Result<f64, String> {
        self.values
            .get(statistic)
            .copied()
            .ok_or_else(|| format!("Missing k6 {metric} statistic {statistic}"))
    }

    /// Read the only configured threshold and check that its evaluation agrees.
    fn limit(&self, metric: &str, statistic: &str, value: f64) -> Result<f64, String> {
        let mut thresholds = self.thresholds.iter();
        let limit = thresholds
            .next()
            .filter(|_| thresholds.next().is_none())
            .and_then(|(expression, threshold)| {
                let (left, right) = expression.split_once('<')?;
                if left.trim() != statistic {
                    return None;
                }
                let limit = right.trim().parse::<f64>().ok()?;
                (limit.is_finite() && (value < limit) == threshold.ok).then_some(limit)
            });
        limit.ok_or_else(|| {
            format!("Expected one evaluated k6 {metric} threshold of the form {statistic}<limit")
        })
    }
}

/// Restrict the observation to the two HTTP gates this card can represent.
fn parse_summary(json: &str) -> Result<PerformanceMetrics, String> {
    let summary: Summary = serde_json::from_str(json)
        .map_err(|error| format!("Expected JSON from k6 handleSummary(data): {error}"))?;
    if summary.metrics.iter().any(|(name, metric)| {
        !matches!(name.as_str(), "http_req_duration" | "http_req_failed")
            && !metric.thresholds.is_empty()
    }) {
        return Err("k6 performance summaries support thresholds on http_req_duration and http_req_failed only".into());
    }
    let metric = |name: &str| {
        summary
            .metrics
            .get(name)
            .ok_or_else(|| format!("Missing k6 metric {name}"))
    };
    let requests = metric("http_reqs")?;
    if requests.value("http_reqs", "count")? <= 0.0 {
        return Err("k6 performance summaries require at least one HTTP request".into());
    }
    let duration = metric("http_req_duration")?;
    let failed = metric("http_req_failed")?;
    let p95_ms = duration.value("http_req_duration", "p(95)")?;
    let error_rate = failed.value("http_req_failed", "rate")?;
    Ok(PerformanceMetrics {
        requests_per_second: requests.value("http_reqs", "rate")?,
        p95_ms,
        p95_limit_ms: duration.limit("http_req_duration", "p(95)", p95_ms)?,
        error_rate,
        error_rate_limit: failed.limit("http_req_failed", "rate", error_rate)?,
    })
}

/// Import the metrics from an already completed k6 run.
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
    let config = &manifest["performance"];
    let path = config["reportPath"]
        .as_str()
        .ok_or("Missing performance reportPath")?
        .to_owned();
    let scenario = config["scenario"]
        .as_str()
        .ok_or("Missing performance scenario")?
        .to_owned();
    let environment = config["environment"]
        .as_str()
        .ok_or("Missing performance environment")?
        .to_owned();
    let commit_sha = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok())
        .filter(|sha| is_full_commit_sha(sha))
        .ok_or("k6 collection requires a full Git commit in --git-commit-sha or GITHUB_SHA")?
        .to_ascii_lowercase();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let (metrics, modified) = tokio::task::spawn_blocking(move || {
        let (json, modified) = local_report::read(&path, &directory, "k6")?;
        let metrics = parse_summary(&json)
            .map_err(|error| format!("{}: {error}", directory.join(path).display()))?;
        Ok::<_, String>((metrics, modified))
    })
    .await
    .map_err(|error| error.to_string())??;
    let local_run_id = modified
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| "k6 report modification time precedes the Unix epoch")?;
    let run = std::env::var("GITHUB_RUN_ID").ok();
    let report_url = args
        .report_url
        .as_ref()
        .map(ToString::to_string)
        .or_else(|| run.as_deref().and_then(local_report::github_run_url));
    let report = Report {
        schema_version: 1,
        source: "k6".into(),
        scope: name.into(),
        run_id: run.unwrap_or_else(|| format!("local:{}", local_run_id.as_nanos())),
        attempt: local_report::github_run_attempt()?,
        commit_sha: Some(commit_sha),
        branch: std::env::var("GITHUB_REF_NAME").ok(),
        observed_at: modified.into(),
        report_url,
        data: ReportData::Performance {
            scenario,
            environment,
            metrics,
        },
    };
    report.validate()?;
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A native end-of-test summary whose latency gate failed.
    fn failing_summary() -> Value {
        json!({
            "metrics": {
                "http_reqs": {"values": {"count": 500, "rate": 20}},
                "http_req_duration": {
                    "values": {"p(95)": 680},
                    "thresholds": {"p(95) < 400": {"ok": false}}
                },
                "http_req_failed": {
                    "values": {"rate": 0.002},
                    "thresholds": {"rate<0.01": {"ok": true}}
                }
            },
            "setup_data": {"local": "not collected"}
        })
    }

    #[test]
    fn k6_collection_keeps_the_failing_threshold_and_measured_load() -> Result<(), String> {
        let metrics = parse_summary(&failing_summary().to_string())?;
        assert!(metrics.p95_ms > metrics.p95_limit_ms);
        assert!(metrics.error_rate < metrics.error_rate_limit);
        assert!((metrics.requests_per_second - 20.0).abs() < f64::EPSILON);
        Ok(())
    }

    #[test]
    fn k6_collection_interprets_strict_thresholds() -> Result<(), String> {
        let mut report = failing_summary();
        let duration = &mut report["metrics"]["http_req_duration"];
        duration["values"]["p(95)"] = json!(399);
        duration["thresholds"]["p(95) < 400"]["ok"] = json!(true);
        let metrics = parse_summary(&report.to_string())?;
        assert!(metrics.p95_ms < metrics.p95_limit_ms);

        let duration = &mut report["metrics"]["http_req_duration"];
        duration["values"]["p(95)"] = json!(400);
        duration["thresholds"]["p(95) < 400"]["ok"] = json!(false);
        let metrics = parse_summary(&report.to_string())?;
        assert!((metrics.p95_ms - metrics.p95_limit_ms).abs() < f64::EPSILON);
        Ok(())
    }

    #[test]
    fn k6_collection_rejects_missing_empty_and_inconsistent_evidence() {
        let mut report = failing_summary();
        report["metrics"]["http_reqs"]["values"]["count"] = json!(0);
        assert!(parse_summary(&report.to_string()).is_err());

        let mut report = failing_summary();
        report["metrics"]["http_req_failed"]["thresholds"] = json!({});
        assert!(parse_summary(&report.to_string()).is_err());

        let mut report = failing_summary();
        report["metrics"]["http_req_duration"]["thresholds"]["p(95) < 400"]["ok"] = json!(true);
        assert!(parse_summary(&report.to_string()).is_err());

        let mut report = failing_summary();
        report["metrics"]["checks"] = json!({
            "values": {"rate": 0.5},
            "thresholds": {"rate>0.95": {"ok": false}}
        });
        assert!(parse_summary(&report.to_string()).is_err());
    }
}
