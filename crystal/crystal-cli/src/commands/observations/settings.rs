//! Import public settings and names-only secret references from one CLI projection.
use super::{local_report, submit_collection};
use crate::args::CollectArgs;
use crystal_core::{
    graphql_types::secret_requirements,
    reports::{ReportData, is_secret_name, validate_manifest_id},
};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

/// Projected evidence for one block and target environment.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettingsInput {
    /// Target environment.
    environment: String,
    /// Values observed at the source layer.
    #[serde(default)]
    variables: BTreeMap<String, String>,
    /// Names of variables backed by secrets.
    #[serde(default)]
    secrets: Vec<String>,
}

/// Keep only explicitly public values, accounting for aliases and secret declarations.
fn project(
    content: &str,
    manifest: &Value,
    public_names: &BTreeMap<String, String>,
) -> Result<ReportData, String> {
    if public_names.len() > 256
        || public_names
            .iter()
            .any(|(name, canonical)| !is_secret_name(name) || !is_secret_name(canonical))
    {
        return Err("invalid publicEnvVars settings allowlist".into());
    }
    let SettingsInput {
        environment,
        mut variables,
        secrets,
    } = serde_json::from_str(content).map_err(|_| "invalid settings input JSON")?;
    let mut protected = secrets.clone();
    protected.extend(
        secret_requirements(manifest.get("secrets"))?
            .into_iter()
            .filter(|entry| entry.environment == environment)
            .map(|entry| entry.name),
    );
    let canonical_names: Vec<_> = protected
        .iter()
        .filter_map(|name| public_names.get(name))
        .cloned()
        .collect();
    protected.extend(canonical_names);
    variables.retain(|name, _| {
        public_names
            .get(name)
            .is_some_and(|canonical| !protected.contains(name) && !protected.contains(canonical))
    });
    Ok(ReportData::Settings {
        environment,
        variables,
        secrets,
    })
}

/// Import a projected file produced by the selected layer's CLI.
pub(crate) async fn run_manifest(
    args: &CollectArgs,
    entrypoint: &Path,
    manifest: &Value,
    name: &str,
    path: Option<&str>,
    public_names: BTreeMap<String, String>,
) -> Result<(), String> {
    let manifest_id = manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    validate_manifest_id(manifest_id)?;
    let path = path.ok_or("Missing settings reportPath")?.to_owned();
    let directory = entrypoint
        .parent()
        .ok_or("Missing manifest directory")?
        .to_owned();
    let (contents, observed_at) =
        tokio::task::spawn_blocking(move || local_report::read(&path, &directory, "Settings"))
            .await
            .map_err(|error| error.to_string())??;
    let data = project(&contents, manifest, &public_names)?;
    let report = local_report::report("settings", name, None, observed_at, data)?;
    submit_collection(args, manifest_id, &report).await
}

#[cfg(test)]
mod tests {
    use super::project;
    use serde_json::json;
    use std::collections::BTreeMap;

    #[test]
    fn uploads_only_allowlisted_values_and_excludes_declared_secrets() -> Result<(), String> {
        let data = project(
            r#"{"environment":"staging","variables":{"PORT":"8080","TOKEN_ALIAS":"credential","OTHER":"private"},"secrets":["API_KEY"]}"#,
            &json!({"secrets":[{"environment":"staging","name":"TOKEN"}]}),
            &BTreeMap::from([
                ("PORT".into(), "PORT".into()),
                ("TOKEN_ALIAS".into(), "TOKEN".into()),
            ]),
        )?;
        assert_eq!(
            serde_json::to_value(data).map_err(|error| error.to_string())?,
            json!({
                "kind":"settings", "environment":"staging", "variables":{"PORT":"8080"}, "secrets":["API_KEY"]
            })
        );
        Ok(())
    }
}
