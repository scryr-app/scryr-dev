//! Read bounded time windows from a Prometheus-compatible query API.

use super::submit_collection;
use crate::args::CollectArgs;
use crystal_core::{
    metrics::{MetricPoint, MetricSeries, MetricStatus, configuration_id},
    reports::{Report, ReportData, is_full_commit_sha, validate_manifest_id},
};
use serde::{Deserialize, Deserializer, Serialize, de::Error as _};
use serde_json::Value;
use std::{
    collections::HashSet,
    time::{Duration, SystemTime},
};
use tokio::task::JoinSet;
use url::Url;

const MAX_QUERY_COUNT: usize = 10;
const MAX_INTERVALS: u32 = 1000;
const MAX_WINDOW_SECONDS: u32 = 7 * 24 * 60 * 60;
const MAX_TIMEOUT_SECONDS: u32 = 30;
const MAX_RESPONSE_BYTES: usize = 2_000_000;

pub(in crate::commands) struct Declaration {
    config: Configuration,
    id: String,
}

impl<'de> Deserialize<'de> for Declaration {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = Value::deserialize(deserializer)?;
        let id = configuration_id(&raw);
        let config: Configuration = serde_json::from_value(raw).map_err(D::Error::custom)?;
        config.validate().map_err(D::Error::custom)?;
        Ok(Self { config, id })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Configuration {
    environment: String,
    window_seconds: u32,
    step_seconds: u32,
    timeout_seconds: u32,
    source: Source,
    queries: Vec<Query>,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Source {
    Prometheus {
        #[serde(deserialize_with = "deserialize_endpoint")]
        endpoint: Url,
        token_env: Option<String>,
    },
}

fn deserialize_endpoint<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Url, D::Error> {
    let endpoint = String::deserialize(deserializer)?;
    Url::parse(&endpoint).map_err(|_| D::Error::custom("invalid Prometheus endpoint"))
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Query {
    name: String,
    expression: String,
    unit: String,
    threshold: Option<Threshold>,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Threshold {
    value: f64,
}

impl Configuration {
    fn validate(&self) -> Result<(), &'static str> {
        let mut environment = self.environment.bytes();
        if self.environment.len() > 128
            || !environment
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric())
            || !environment.all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
        {
            return Err("invalid metrics environment");
        }
        if self.step_seconds == 0
            || self.step_seconds > self.window_seconds
            || self.window_seconds > MAX_WINDOW_SECONDS
            || self.window_seconds > self.step_seconds.saturating_mul(MAX_INTERVALS)
            || !self.window_seconds.is_multiple_of(self.step_seconds)
        {
            return Err("metrics window must contain 1 to 1000 complete steps over at most 7 days");
        }
        if !(1..=MAX_TIMEOUT_SECONDS).contains(&self.timeout_seconds) {
            return Err("metrics timeout must be between 1 and 30 seconds");
        }
        if self.queries.is_empty() || self.queries.len() > MAX_QUERY_COUNT {
            return Err("metrics requires between 1 and 10 queries");
        }
        let mut names = HashSet::new();
        for query in &self.queries {
            if query.name.trim().is_empty()
                || query.name.chars().count() > 128
                || !names.insert(query.name.as_str())
                || query.expression.trim().is_empty()
                || query.expression.chars().count() > 4096
                || query.unit.is_empty()
                || query.unit.chars().count() > 32
                || query.unit.chars().any(char::is_whitespace)
                || query
                    .threshold
                    .as_ref()
                    .is_some_and(|threshold| !threshold.value.is_finite())
            {
                return Err("invalid or duplicate metrics query");
            }
        }
        let Source::Prometheus {
            endpoint,
            token_env,
        } = &self.source;
        if !matches!(endpoint.scheme(), "http" | "https")
            || !endpoint.has_host()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.query().is_some()
            || endpoint.fragment().is_some()
        {
            return Err(
                "Prometheus endpoint requires an HTTP(S) base URL without credentials, query or fragment",
            );
        }
        if token_env.as_ref().is_some_and(|name| {
            let mut chars = name.bytes();
            name.len() > 256
                || !chars
                    .next()
                    .is_some_and(|c| c.is_ascii_alphabetic() || c == b'_')
                || !chars.all(|c| c.is_ascii_alphanumeric() || c == b'_')
        }) {
            return Err("Prometheus tokenEnv must name an environment variable");
        }
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Window {
    start: u64,
    end: u64,
    step: u32,
}

impl Window {
    fn current(config: &Configuration) -> Result<Self, String> {
        let now = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .map_err(|_| "system time precedes the Unix epoch")?
            .as_secs();
        let step = u64::from(config.step_seconds);
        let end = now - now % step;
        let start = end
            .checked_sub(u64::from(config.window_seconds))
            .ok_or("metrics window precedes the Unix epoch")?;
        Ok(Self {
            start,
            end,
            step: config.step_seconds,
        })
    }
}

#[derive(Serialize)]
struct RangeQuery<'a> {
    query: &'a str,
    start: u64,
    end: u64,
    step: u32,
    timeout: String,
    limit: u8,
}

#[derive(Deserialize)]
struct RangeResponse {
    status: String,
    data: RangeData,
    #[serde(default)]
    warnings: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RangeData {
    result_type: String,
    result: Vec<RangeSeries>,
}

#[derive(Deserialize)]
struct RangeSeries {
    values: Vec<(f64, String)>,
}

/// Convert a single series into typed observations and preserve gaps in the requested grid.
fn parse_range_response(bytes: &[u8], window: Window) -> Result<Vec<MetricPoint>, &'static str> {
    let response: RangeResponse =
        serde_json::from_slice(bytes).map_err(|_| "invalid Prometheus range response")?;
    if response.status != "success" || response.data.result_type != "matrix" {
        return Err("Prometheus range query did not return a matrix");
    }
    if !response.warnings.is_empty() {
        return Err("Prometheus returned warnings for the range query");
    }
    let mut series = response.data.result.into_iter();
    let Some(series_values) = series.next() else {
        return Ok(Vec::new());
    };
    if series.next().is_some() {
        return Err("metrics queries must return a single series");
    }
    let mut samples = series_values.values.into_iter().peekable();
    let mut points = Vec::new();
    for seconds in (window.start..=window.end).step_by(window.step as usize) {
        let timestamp = Duration::from_secs(seconds).as_secs_f64();
        let value = if samples
            .peek()
            .is_some_and(|(sample_time, _)| (*sample_time - timestamp).abs() < f64::EPSILON)
        {
            let (_, value) = samples.next().ok_or("missing Prometheus sample")?;
            let value: f64 = value
                .parse()
                .map_err(|_| "invalid Prometheus sample value")?;
            value.is_finite().then_some(value)
        } else {
            None
        };
        points.push(MetricPoint { timestamp, value });
    }
    if samples.next().is_some() {
        return Err("Prometheus returned samples outside the requested time grid");
    }
    if points.iter().all(|point| point.value.is_none()) {
        points.clear();
    }
    Ok(points)
}

#[derive(Clone)]
struct Prometheus {
    client: reqwest::Client,
    endpoint: Url,
    token: Option<reqwest::header::HeaderValue>,
    timeout_seconds: u32,
}

impl Prometheus {
    fn new(config: &Configuration) -> Result<Self, &'static str> {
        let Source::Prometheus {
            endpoint,
            token_env,
        } = &config.source;
        let mut endpoint = endpoint.clone();
        endpoint
            .path_segments_mut()
            .map_err(|()| "invalid Prometheus endpoint")?
            .pop_if_empty()
            .extend(["api", "v1", "query_range"]);
        let token = token_env
            .as_ref()
            .map(|name| {
                let value = std::env::var(name).map_err(|_| "Prometheus token is unset")?;
                if value.trim().is_empty() {
                    return Err("Prometheus token is empty");
                }
                let mut header = reqwest::header::HeaderValue::from_str(&format!("Bearer {value}"))
                    .map_err(|_| "invalid Prometheus token")?;
                header.set_sensitive(true);
                Ok(header)
            })
            .transpose()?;
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(u64::from(config.timeout_seconds)))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("scryr-metrics")
            .build()
            .map_err(|_| "could not configure Prometheus client")?;
        Ok(Self {
            client,
            endpoint,
            token,
            timeout_seconds: config.timeout_seconds,
        })
    }

    async fn query(
        &self,
        expression: &str,
        window: Window,
    ) -> Result<Vec<MetricPoint>, &'static str> {
        let mut request = self.client.post(self.endpoint.clone()).form(&RangeQuery {
            query: expression,
            start: window.start,
            end: window.end,
            step: window.step,
            timeout: format!("{}s", self.timeout_seconds),
            limit: 2,
        });
        if let Some(token) = &self.token {
            request = request.header(reqwest::header::AUTHORIZATION, token);
        }
        let mut response = request.send().await.map_err(|error| {
            if error.is_timeout() {
                "Prometheus range request timed out"
            } else {
                "could not reach Prometheus"
            }
        })?;
        if !response.status().is_success() {
            return Err("Prometheus rejected the range request");
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "could not read Prometheus response")?
        {
            if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
                return Err("Prometheus range response exceeds 2 MB");
            }
            bytes.extend_from_slice(&chunk);
        }
        parse_range_response(&bytes, window)
    }
}

async fn collect_queries(
    config: &Configuration,
    window: Window,
) -> Result<(Vec<MetricSeries>, Vec<String>), String> {
    let client = Prometheus::new(config);
    let mut requests = JoinSet::new();
    for (index, query) in config.queries.iter().cloned().enumerate() {
        let client = client.clone();
        requests.spawn(async move {
            let result = match client {
                Ok(client) => client.query(&query.expression, window).await,
                Err(error) => Err(error),
            };
            let (status, points, error) = match result {
                Ok(points) if points.is_empty() => (MetricStatus::Missing, points, None),
                Ok(points) => (MetricStatus::Available, points, None),
                Err(error) => (
                    MetricStatus::Failed,
                    Vec::new(),
                    Some(format!("{}: {error}", query.name)),
                ),
            };
            (
                index,
                MetricSeries {
                    name: query.name,
                    unit: query.unit,
                    upper_limit: query.threshold.map(|limit| limit.value),
                    status,
                    points,
                },
                error,
            )
        });
    }
    let mut results = Vec::with_capacity(config.queries.len());
    while let Some(result) = requests.join_next().await {
        results.push(result.map_err(|_| "metrics query worker did not complete")?);
    }
    results.sort_unstable_by_key(|(index, _, _)| *index);
    let mut series = Vec::with_capacity(results.len());
    let mut errors = Vec::new();
    for (_, observation, error) in results {
        series.push(observation);
        if let Some(error) = error {
            errors.push(error);
        }
    }
    Ok((series, errors))
}

/// Collect and submit a range observation, retaining per-query failure states.
pub(in crate::commands) async fn run_manifest(
    args: &CollectArgs,
    manifest: &Value,
    name: &str,
    declaration: &Declaration,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let commit_sha = args
        .common
        .git_commit_sha
        .clone()
        .or_else(|| std::env::var("GITHUB_SHA").ok());
    if commit_sha
        .as_deref()
        .is_some_and(|sha| !is_full_commit_sha(sha))
    {
        return Err(
            "metrics collection requires a full Git commit when a revision is supplied".into(),
        );
    }
    let config = &declaration.config;
    let window = Window::current(config)?;
    let (series, errors) = collect_queries(config, window).await?;
    let report = Report {
        schema_version: 1,
        source: "prometheus".into(),
        scope: name.into(),
        run_id: format!("range:{}:{}:{}", window.start, window.end, window.step),
        attempt: 1,
        commit_sha: commit_sha.map(|sha| sha.to_ascii_lowercase()),
        branch: std::env::var("GITHUB_REF_NAME").ok(),
        observed_at: (SystemTime::UNIX_EPOCH + Duration::from_secs(window.end)).into(),
        report_url: None,
        data: ReportData::Metrics {
            configuration_id: declaration.id.clone(),
            environment: config.environment.clone(),
            window_start: Duration::from_secs(window.start).as_secs_f64(),
            window_end: Duration::from_secs(window.end).as_secs_f64(),
            step_seconds: window.step,
            series,
        },
    };
    report.validate()?;
    submit_collection(args, manifest_id, &report).await?;
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WINDOW: Window = Window {
        start: 100,
        end: 120,
        step: 5,
    };

    #[test]
    fn range_distinguishes_numeric_zero_and_gaps() -> Result<(), &'static str> {
        let points = parse_range_response(
            br#"{"status":"success","data":{"resultType":"matrix","result":[
                {"metric":{},"values":[[100,"0"],[105,"NaN"],[115,"2.5"],[120,"+Inf"]]}
            ]}}"#,
            WINDOW,
        )?;
        let values = &points.iter().map(|point| point.value).collect::<Vec<_>>();
        assert_eq!(values, &[Some(0.0), None, None, Some(2.5), None]);
        Ok(())
    }

    #[test]
    fn range_without_finite_data_is_missing() -> Result<(), &'static str> {
        for response in [
            br#"{"status":"success","data":{"resultType":"matrix","result":[]}}"#.as_slice(),
            br#"{"status":"success","data":{"resultType":"matrix","result":[{"values":[[100,"NaN"]]}]}}"#.as_slice(),
        ] {
            assert!(parse_range_response(response, WINDOW)?.is_empty());
        }
        Ok(())
    }

    #[test]
    fn range_rejects_multiple_series_and_off_grid_samples() {
        for response in [
            br#"{"status":"success","data":{"resultType":"matrix","result":[{"values":[]},{"values":[]}]}}"#.as_slice(),
            br#"{"status":"success","data":{"resultType":"matrix","result":[{"values":[[101,"0"]]}]}}"#.as_slice(),
            br#"{"status":"success","data":{"resultType":"matrix","result":[{"values":[[100,"0"],[100,"1"]]}]}}"#.as_slice(),
        ] {
            assert!(parse_range_response(response, WINDOW).is_err());
        }
    }
}
