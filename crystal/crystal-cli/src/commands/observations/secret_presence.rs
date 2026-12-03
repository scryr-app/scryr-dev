//! Check required environment variables and collect only their presence.

use super::submit_collection;
use crate::args::CollectArgs;
use crystal_core::reports::{
    Report, ReportData, SecretPresence, SecretStatus, is_secret_environment, is_secret_name,
    validate_manifest_id,
};
use serde::Deserialize;
use serde_json::Value;
use std::time::SystemTime;

/// One environment-scoped secret name declared in the manifest.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SecretRequirement {
    /// Environment variable name.
    name: String,
    /// Deployment or CI environment represented by the runner.
    environment: String,
}

/// Observe declared requirements for only the selected environment.
fn observe(
    requirements: Vec<SecretRequirement>,
    environment: &str,
    is_available: impl Fn(&str) -> bool,
) -> Result<ReportData, String> {
    if !is_secret_environment(environment)
        || requirements.iter().any(|requirement| {
            !is_secret_environment(&requirement.environment) || !is_secret_name(&requirement.name)
        })
    {
        return Err("Invalid secret name or environment".into());
    }
    let requirements: Vec<_> = requirements
        .into_iter()
        .filter(|requirement| requirement.environment == environment)
        .map(|requirement| {
            let status = if is_available(&requirement.name) {
                SecretStatus::Available
            } else {
                SecretStatus::Missing
            };
            SecretPresence {
                name: requirement.name,
                status,
            }
        })
        .collect();
    if requirements.is_empty() {
        return Err("The selected environment has no declared secret requirements".into());
    }
    Ok(ReportData::SecretPresence {
        environment: environment.into(),
        requirements,
    })
}

/// Upload availability for the explicitly selected runner environment.
pub(crate) async fn run_manifest(
    args: &CollectArgs,
    manifest: &Value,
    name: &str,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let environment = args
        .environment
        .as_deref()
        .ok_or("Secret presence collection requires --environment")?;
    let requirements: Vec<SecretRequirement> = serde_json::from_value(manifest["secrets"].clone())
        .map_err(|_| "Invalid declarations for required secrets")?;
    let data = observe(requirements, environment, |name| {
        std::env::var_os(name).is_some_and(|value| !value.is_empty())
    })?;
    let observed_at = SystemTime::now();
    let local_run_id = observed_at
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| "Secret observation time precedes the Unix epoch")?;
    let report = Report {
        schema_version: 1,
        source: "secret-presence".into(),
        scope: name.into(),
        run_id: format!("local:{}", local_run_id.as_nanos()),
        attempt: 1,
        commit_sha: None,
        branch: None,
        observed_at: observed_at.into(),
        report_url: None,
        data,
    };
    report.validate()?;
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn presence_checks_only_the_selected_environment_and_emits_only_names_and_statuses()
    -> Result<(), String> {
        let requirements = serde_json::from_value(json!([
            {"name": "DATABASE_URL", "environment": "staging"},
            {"name": "API_TOKEN", "environment": "staging"},
            {"name": "PRODUCTION_TOKEN", "environment": "production"}
        ]))
        .map_err(|error| error.to_string())?;
        let data = observe(requirements, "staging", |name| {
            assert_ne!(name, "PRODUCTION_TOKEN");
            name == "DATABASE_URL"
        })?;
        let payload = serde_json::to_value(data).map_err(|error| error.to_string())?;
        assert_eq!(payload["environment"], "staging");
        assert_eq!(
            payload["requirements"],
            json!([
                {"name": "DATABASE_URL", "status": "available"},
                {"name": "API_TOKEN", "status": "missing"}
            ])
        );
        assert!(observe(Vec::new(), "production", |_| false).is_err());
        Ok(())
    }
}
