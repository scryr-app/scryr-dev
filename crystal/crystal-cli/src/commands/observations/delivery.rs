//! Collect delivery evidence through GitHub CLI without executing project tasks.
#![allow(clippy::missing_docs_in_private_items)]
mod normalize;

use super::gh;
use crate::args::CollectArgs;
use crystal_core::delivery::{DeliverySnapshot, GitHubDelivery};
use crystal_core::reports::{Report, ReportData};
use serde_json::Value;

pub(crate) async fn run_manifest(
    args: &CollectArgs,
    manifest: &Value,
    token_env: Option<&str>,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    let config: GitHubDelivery = serde_json::from_value(manifest["delivery"].clone())
        .map_err(|e| format!("Invalid or missing delivery configuration: {e}"))?;
    config.validate()?;
    let task = args.delivery.resolve_task(&config.tasks)?;
    let snapshot = if let Some(path) = &args.delivery.file {
        let metadata = std::fs::metadata(path).map_err(|e| e.to_string())?;
        if metadata.len() > 2_000_000 {
            return Err("Delivery snapshot exceeds 2 MB".into());
        }
        serde_json::from_slice::<DeliverySnapshot>(&std::fs::read(path).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?
    } else {
        let config = config.clone();
        let id = manifest_id.to_owned();
        let limit = task.limit;
        let verify = task.verify_attestations;
        let api = gh::GitHub::new(config.repository.host.clone(), token_env)?;
        tokio::task::spawn_blocking(move || {
            normalize::collect_with_api(&config, &id, limit, verify, &api)
        })
        .await
        .map_err(|e| e.to_string())??
    };
    if snapshot.host != config.repository.host
        || snapshot.repository != format!("{}/{}", config.repository.owner, config.repository.name)
        || snapshot.configuration.as_ref().is_none_or(|configuration| {
            serde_json::to_value(configuration).ok() != serde_json::to_value(&config).ok()
        })
    {
        return Err("Snapshot does not match the manifest delivery configuration".into());
    }
    snapshot.validate_for_manifest(manifest_id)?;
    let report = Report {
        schema_version: 1,
        source: "github".into(),
        scope: format!("{}/{}", snapshot.host, snapshot.repository),
        run_id: snapshot.observed_at.to_rfc3339(),
        attempt: 1,
        commit_sha: None,
        branch: None,
        observed_at: snapshot.observed_at,
        report_url: Some(format!("https://{}/{}", snapshot.host, snapshot.repository)),
        data: ReportData::Delivery {
            snapshot: Box::new(snapshot),
        },
    };
    report.validate()?;
    super::submit_collection(args, manifest_id, &report).await
}
