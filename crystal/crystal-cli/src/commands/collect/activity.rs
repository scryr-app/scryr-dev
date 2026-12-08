//! Best-effort diagram activity surrounding each collector run.

use std::{future::Future, time::Duration};

use serde_json::{Value, json};

use crate::args::{CollectArgs, default_endpoint};

/// Leave room for a missed request before the server's 30-second lease expires.
const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(10);
/// Bound delays from unavailable telemetry so collector jobs can proceed.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(2);
/// Report one event in the lifetime of a collector run.
const RECORD_ACTIVITY: &str = r"
mutation CollectorActivity($manifestId: String!, $runId: UUID!, $phase: CollectorActivityPhase!) {
  recordCollectorActivity(manifestId: $manifestId, runId: $runId, phase: $phase)
}
";

/// A short lease owned by a single execution, independent of retries or parallel collectors.
struct Reporter<'a> {
    /// HTTP client reused for the lease's requests.
    client: reqwest::Client,
    /// Validated GraphQL endpoint.
    endpoint: url::Url,
    /// Organization requested by the reporting CLI.
    organization: Option<&'a str>,
    /// Stable ID of the block with the active collector.
    manifest_id: &'a str,
    /// Unique ID for this execution.
    run_id: String,
}

impl<'a> Reporter<'a> {
    /// Prepare activity reporting when the collector will publish to a server.
    fn new(args: &'a CollectArgs, manifest_id: Option<&'a str>) -> Option<Self> {
        if args.dry_run {
            return None;
        }
        let manifest_id = manifest_id?;
        crystal_core::reports::validate_manifest_id(manifest_id).ok()?;
        let endpoint = args
            .common
            .graphql_url
            .as_deref()
            .map_or_else(default_endpoint, str::to_owned);
        let endpoint = super::super::report::endpoint(&endpoint).ok()?;
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("scryr-collector")
            .build()
            .ok()?;
        Some(Self {
            client,
            endpoint,
            organization: args.common.clerk_org_id.as_deref(),
            manifest_id,
            run_id: format!("{:032x}", rand::random::<u128>()),
        })
    }

    /// Bound delays from the activity endpoint.
    async fn record(&self, phase: &str) -> bool {
        tokio::time::timeout(REQUEST_TIMEOUT, self.request(phase))
            .await
            .is_ok_and(|result| result == Some(true))
    }

    /// Send an authenticated activity event using the report's own endpoint and organization.
    async fn request(&self, phase: &str) -> Option<bool> {
        let mut request = self.client.post(self.endpoint.clone()).json(&json!({
            "query": RECORD_ACTIVITY,
            "variables": {"manifestId": self.manifest_id, "runId": self.run_id, "phase": phase},
        }));
        if let Ok(token) = std::env::var("SCRYR_TOKEN") {
            request = request.bearer_auth(token);
        } else if !matches!(
            self.endpoint.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]")
        ) {
            // Activity must leave OAuth refresh to the actual report upload.
            request = request.bearer_auth(crate::auth::session::cached_access_token()?);
        }
        if let Some(organization) = self.organization {
            request = request.header("X-Scryr-Clerk-Org-Id", organization);
        }
        let response = request.send().await.ok()?.error_for_status().ok()?;
        let body = response.json::<Value>().await.ok()?;
        body["data"]["recordCollectorActivity"].as_bool()
    }

    /// Renew the lease while the collector keeps running.
    async fn heartbeat(&self) {
        tokio::time::sleep(HEARTBEAT_INTERVAL).await;
        self.record("HEARTBEAT").await;
    }
}

/// Publish collector activity when the server supports it and preserve the collector result.
pub(super) async fn track<T>(
    args: &CollectArgs,
    manifest_id: Option<&str>,
    job: impl Future<Output = T>,
) -> T {
    let Some(reporter) = Reporter::new(args, manifest_id) else {
        return job.await;
    };
    if !reporter.record("STARTED").await {
        return job.await;
    }
    tokio::pin!(job);
    let result = loop {
        tokio::select! {
            result = &mut job => break result,
            () = reporter.heartbeat() => {}
        }
    };
    reporter.record("FINISHED").await;
    result
}
