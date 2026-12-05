//! Shared time-series observations from metrics collectors.
#![allow(clippy::unused_async_trait_impl)] // async-graphql enum derives require async.

use async_graphql::{Enum, SimpleObject};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fmt::Write as _;

/// The outcome of one configured range query.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MetricStatus {
    /// The backend returned numeric samples.
    Available,
    /// The backend returned no usable samples.
    Missing,
    /// The backend could not complete the query.
    Failed,
}

/// A single evaluation of a metrics query.
#[derive(Clone, Debug, Deserialize, Serialize, SimpleObject)]
#[serde(deny_unknown_fields)]
pub struct MetricPoint {
    /// Seconds since the Unix epoch.
    pub timestamp: f64,
    /// A finite sample, or a gap.
    pub value: Option<f64>,
}

/// Samples and definition of a named query within one collection window.
#[derive(Clone, Debug, Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MetricSeries {
    /// Manifest-defined display name.
    pub name: String,
    /// Manifest-defined unit of measure.
    pub unit: String,
    /// Inclusive upper limit in the configured unit.
    pub upper_limit: Option<f64>,
    /// Query outcome.
    pub status: MetricStatus,
    /// Samples in increasing timestamp order.
    pub points: Vec<MetricPoint>,
}

/// Identify the metrics configuration without storing its endpoint or queries in the observation.
#[must_use]
pub fn configuration_id(configuration: &Value) -> String {
    let mut configuration = configuration.clone();
    configuration.sort_all_objects();
    Sha256::digest(configuration.to_string()).iter().fold(
        String::with_capacity(64),
        |mut output, byte| {
            let _ = write!(output, "{byte:02x}");
            output
        },
    )
}

pub(crate) fn validate_series(
    window_start: f64,
    window_end: f64,
    step_seconds: u32,
    series: &[MetricSeries],
) -> Result<(), String> {
    let window = window_end - window_start;
    let step = f64::from(step_seconds);
    if !(0.0..=253_402_300_799.0).contains(&window_start)
        || !(0.0..=253_402_300_799.0).contains(&window_end)
        || step_seconds == 0
        || window < step
        || window > (step * 1000.0).min(604_800.0)
        || !(1..=10).contains(&series.len())
    {
        return Err("invalid metrics window, step, or series count".into());
    }
    let mut names = HashSet::new();
    for item in series {
        if item.name.trim().is_empty()
            || item.name.chars().count() > 128
            || !names.insert(&item.name)
            || item.unit.is_empty()
            || item.unit.chars().count() > 32
            || item.unit.chars().any(char::is_whitespace)
            || item.upper_limit.is_some_and(|limit| !limit.is_finite())
            || item.points.len() > 1001
            || (item.status == MetricStatus::Available)
                != item.points.iter().any(|point| point.value.is_some())
            || (item.status == MetricStatus::Failed && !item.points.is_empty())
        {
            return Err("invalid metrics series".into());
        }
        let mut previous = f64::NEG_INFINITY;
        for point in &item.points {
            if !point.timestamp.is_finite()
                || !(window_start..=window_end).contains(&point.timestamp)
                || point.timestamp <= previous
                || point.value.is_some_and(|value| !value.is_finite())
            {
                return Err("invalid metrics sample".into());
            }
            previous = point.timestamp;
        }
    }
    Ok(())
}
