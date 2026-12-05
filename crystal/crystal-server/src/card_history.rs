//! Attach organization-scoped evidence while retaining the authored declarations.

use crystal_core::graphql_types::{
    HealthChecksObservation, SecretRequirementStatus, SettingEvidence, SettingSource,
    SettingVariable, secret_requirements,
};
use crystal_core::persistence::{self, DatabasePool};
use crystal_core::reports::{ReportData, SecretStatus};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Enrich only the response copy and ignore any authored evidence fields.
pub(crate) async fn attach_card_history(
    pool: &DatabasePool,
    org: &str,
    raw_json: &mut Value,
    revision: Option<&str>,
) -> Result<(), String> {
    let Some(block) = raw_json.as_object_mut() else {
        return Ok(());
    };
    block.remove("healthChecks");
    block.remove("missingHealthCollectors");
    block.remove("secretStatuses");
    block.remove("settingEvidence");

    let (health, missing) = attach_health_checks(pool, org, block, revision).await?;
    let secrets = attach_secret_statuses(pool, org, block).await?;
    if !health.is_empty() {
        block.insert(
            "healthChecks".into(),
            serde_json::to_value(health).map_err(|error| error.to_string())?,
        );
    }
    if !missing.is_empty() {
        block.insert("missingHealthCollectors".into(), Value::from(missing));
    }
    let settings = attach_setting_evidence(pool, org, block, &secrets).await?;
    block.insert(
        "settingEvidence".into(),
        serde_json::to_value(settings).map_err(|error| error.to_string())?,
    );
    if !secrets.is_empty() {
        block.insert(
            "secretStatuses".into(),
            serde_json::to_value(secrets).map_err(|error| error.to_string())?,
        );
    }
    Ok(())
}

fn collector_names<'a>(
    block: &'a Map<String, Value>,
    provider: &'a str,
) -> impl Iterator<Item = &'a str> {
    block
        .get("collectors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(move |entry| entry["provider"] == provider)
        .filter_map(|entry| entry["name"].as_str())
}

async fn attach_health_checks(
    pool: &DatabasePool,
    org: &str,
    block: &Map<String, Value>,
    revision: Option<&str>,
) -> Result<(Vec<HealthChecksObservation>, Vec<String>), String> {
    let mut observations = Vec::new();
    let mut missing = Vec::new();
    for name in collector_names(block, "health") {
        let id = block
            .get("manifestId")
            .and_then(Value::as_str)
            .ok_or("health requires a stable manifestId")?;
        if let Some(report) = persistence::read_health_report(pool, org, id, name, revision).await?
            && let ReportData::Health { checks } = report.data
            && let Some(commit_sha) = report.commit_sha
        {
            observations.push(HealthChecksObservation {
                name: name.into(),
                commit_sha,
                observed_at: report.observed_at.to_rfc3339(),
                checks,
            });
        } else {
            missing.push(name.to_owned());
        }
    }
    Ok((observations, missing))
}

async fn attach_secret_statuses(
    pool: &DatabasePool,
    org: &str,
    block: &Map<String, Value>,
) -> Result<Vec<SecretRequirementStatus>, String> {
    let requirements = secret_requirements(block.get("secrets"))?;
    let mut snapshots = HashMap::new();
    if let Some(collector_name) = collector_names(block, "secret-presence").next()
        && !requirements.is_empty()
    {
        let id = block
            .get("manifestId")
            .and_then(Value::as_str)
            .ok_or("secret presence requires a stable manifestId")?;
        for entry in &requirements {
            if !snapshots.contains_key(entry.environment.as_str()) {
                let report = persistence::read_secret_presence_report(
                    pool,
                    org,
                    id,
                    collector_name,
                    &entry.environment,
                )
                .await?;
                snapshots.insert(entry.environment.as_str(), report);
            }
        }
    }

    Ok(requirements
        .iter()
        .map(|entry| {
            let observation = snapshots
                .get(entry.environment.as_str())
                .and_then(Option::as_ref)
                .and_then(|report| {
                    let ReportData::SecretPresence { requirements, .. } = &report.data else {
                        return None;
                    };
                    let status = requirements
                        .iter()
                        .find(|evidence| evidence.name == entry.name)?
                        .status;
                    Some((status, report.observed_at.to_rfc3339()))
                });
            let (status, observed_at) = observation
                .map_or((SecretStatus::Unknown, None), |(status, time)| {
                    (status, Some(time))
                });
            SecretRequirementStatus {
                name: entry.name.clone(),
                environment: entry.environment.clone(),
                status,
                observed_at,
            }
        })
        .collect())
}

async fn attach_setting_evidence(
    pool: &DatabasePool,
    org: &str,
    block: &Map<String, Value>,
    declared_secrets: &[SecretRequirementStatus],
) -> Result<SettingEvidence, String> {
    let mut groups = BTreeMap::<(String, String), Vec<SettingSource>>::new();
    let mut secret_keys = BTreeSet::new();
    let mut uncollected_layers = Vec::new();
    for entry in declared_secrets {
        secret_keys.insert((entry.environment.clone(), entry.name.clone()));
    }
    for collector in block
        .get("collectors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|entry| entry["provider"] == "settings")
    {
        let layer = collector["name"]
            .as_str()
            .ok_or("Settings require a named collector")?;
        let id = block["manifestId"]
            .as_str()
            .ok_or("Settings require a stable manifestId")?;
        let aliases = &collector["publicEnvVars"];
        let reports = persistence::read_settings_reports(pool, org, id, layer).await?;
        if reports.is_empty() {
            uncollected_layers.push(layer.to_owned());
        }
        for report in reports {
            let ReportData::Settings {
                environment,
                variables,
                secrets,
            } = report.data
            else {
                continue;
            };
            for name in secrets {
                let name = aliases[&name].as_str().map(str::to_owned).unwrap_or(name);
                secret_keys.insert((environment.clone(), name));
            }
            for (source_name, value) in variables {
                let Some(name) = aliases[&source_name].as_str() else {
                    continue;
                };
                groups
                    .entry((environment.clone(), name.to_owned()))
                    .or_default()
                    .push(SettingSource {
                        layer: layer.to_owned(),
                        source_name,
                        value,
                        observed_at: report.observed_at.to_rfc3339(),
                    });
            }
        }
    }
    Ok(SettingEvidence {
        variables: groups
            .into_iter()
            .filter_map(|((environment, name), mut sources)| {
                if secret_keys.contains(&(environment.clone(), name.clone())) {
                    return None;
                }
                sources.retain(|source| {
                    !secret_keys.contains(&(environment.clone(), source.source_name.clone()))
                });
                (!sources.is_empty()).then_some(SettingVariable {
                    name,
                    environment,
                    sources,
                })
            })
            .collect(),
        secret_names: secret_keys
            .into_iter()
            .map(|(_, name)| name)
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect(),
        uncollected_layers,
    })
}

#[cfg(test)]
mod tests {
    use super::attach_card_history;
    use async_graphql::{EmptyMutation, EmptySubscription, Object, Schema};
    use crystal_core::{
        graphql_types::Block,
        manifest::ManifestRequestContext,
        persistence::{self, DatabasePool},
        reports::Report,
    };
    use serde_json::{Value, json};

    struct CardQuery(Value);

    #[Object]
    impl CardQuery {
        async fn block(&self) -> Block {
            Block {
                raw_json: self.0.clone(),
            }
        }
    }

    #[tokio::test]
    async fn cards_use_revision_and_environment_scoped_evidence()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::Sqlite(sqlite);
        let principal = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "org".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let revision = "a".repeat(40);
        for (commit, observed, status) in [
            (revision.clone(), "2026-01-01T00:00:00Z", "passed"),
            ("b".repeat(40), "2026-01-02T00:00:00Z", "failed"),
        ] {
            let report: Report = serde_json::from_value(json!({
                "schemaVersion":1, "source":"health", "scope":"checks",
                "runId":commit, "attempt":1, "commitSha":commit, "observedAt":observed,
                "data":{"kind":"health", "checks":[{"name":"ty", "category":"type-check", "status":status}]}
            }))?;
            persistence::record_report(&pool, &principal, "api", report).await?;
        }
        let report = json!({
            "schemaVersion":1, "source":"secret-presence", "scope":"secrets",
            "runId":"local", "attempt":1, "observedAt":"2026-01-01T00:00:00Z",
            "data":{"kind":"secretPresence", "environment":"staging",
                "requirements":[{"name":"TOKEN","status":"available"}]}
        });
        let mut invalid = report.clone();
        invalid["data"]["requirements"][0]["value"] = json!("test-value");
        assert!(serde_json::from_value::<Report>(invalid).is_err());
        persistence::record_report(&pool, &principal, "api", serde_json::from_value(report)?)
            .await?;

        let mut block = json!({
            "manifestId":"api",
            "cardTypes":["health","secrets","info","vulnerabilities","artifacts","deployments"],
            "collectors":[{"name":"checks","provider":"health"},
                           {"name":"tests","provider":"health"},
                           {"name":"secrets","provider":"secret-presence"}],
            "secrets":[{"name":"TOKEN","environment":"staging"},{"name":"TOKEN","environment":"prod"}],
            "healthChecks":[{"commitSha":"forged"}],
            "missingHealthCollectors":["forged"],
            "secretStatuses":[{"name":"TOKEN","environment":"prod","status":"available"}],
        });
        attach_card_history(&pool, "other-org", &mut block, Some(&revision)).await?;
        assert!(block.get("healthChecks").is_none());
        assert_eq!(block["missingHealthCollectors"], json!(["checks", "tests"]));
        assert_eq!(block["secretStatuses"][0]["status"], "unknown");
        assert_eq!(block["secretStatuses"][1]["status"], "unknown");

        attach_card_history(&pool, "org", &mut block, Some(&revision)).await?;
        let schema = Schema::build(CardQuery(block), EmptyMutation, EmptySubscription).finish();
        let result = schema
            .execute(
                "{ block { cards { __typename
                ... on HealthCard { type missingCollectors checks { name commitSha checks { category status } } }
                ... on SecretsCard { type requirements { environment status } }
            } } }",
            )
            .await;
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert_eq!(
            result.data.into_json()?,
            json!({"block":{"cards":[
                {"__typename":"HealthCard","type":"HEALTH","missingCollectors":["tests"],"checks":[
                    {"name":"checks","commitSha":revision,
                     "checks":[{"category":"TYPE_CHECK","status":"PASSED"}]}
                ]},
                {"__typename":"SecretsCard","type":"SECRETS","requirements":[
                    {"environment":"staging","status":"AVAILABLE"},
                    {"environment":"prod","status":"UNKNOWN"}
                ]},
                {"__typename":"InfoCard"},
                {"__typename":"VulnerabilitiesCard"},
                {"__typename":"ArtifactsCard"},
                {"__typename":"DeploymentsCard"}
            ]}})
        );
        Ok(())
    }

    #[tokio::test]
    async fn setting_groups_latest_values_by_environment_and_hides_secret_groups()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::Sqlite(sqlite);
        let principal = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "org".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        for (layer, environment, time, variables, secrets) in [
            (
                "docker",
                "staging",
                "2026-01-01T00:00:00Z",
                json!({"PORT":"old"}),
                json!([]),
            ),
            (
                "docker",
                "staging",
                "2026-01-02T00:00:00Z",
                json!({"PORT":"8080","TOKEN":"hidden"}),
                json!([]),
            ),
            (
                "helm",
                "staging",
                "2026-01-03T00:00:00Z",
                json!({"HTTP_PORT":"9090"}),
                json!(["TOKEN"]),
            ),
            (
                "helm",
                "production",
                "2026-01-04T00:00:00Z",
                json!({"HTTP_PORT":"8080"}),
                json!([]),
            ),
        ] {
            let report = serde_json::from_value(json!({
                "schemaVersion": 1, "source": "settings", "scope": layer,
                "runId": time, "attempt": 1, "observedAt": time,
                "data": {"kind": "settings", "environment": environment,
                         "variables": variables, "secrets": secrets}
            }))?;
            persistence::record_report(&pool, &principal, "api", report).await?;
        }
        let mut block = json!({
            "manifestId": "api",
            "collectors": [
                {"name":"docker","provider":"settings","publicEnvVars":{"PORT":"PORT","TOKEN":"TOKEN"}},
                {"name":"helm","provider":"settings","publicEnvVars":{"HTTP_PORT":"PORT"}},
                {"name":"runtime","provider":"settings"}
            ],
            "secrets": [{"name":"DECLARED_ONLY","environment":"production"}],
            "settingEvidence": {"secretNames":["FORGED"]}
        });
        attach_card_history(&pool, "other-org", &mut block, None).await?;
        assert_eq!(block["settingEvidence"]["variables"], json!([]));
        attach_card_history(&pool, "org", &mut block, None).await?;
        let schema = Schema::build(CardQuery(block), EmptyMutation, EmptySubscription).finish();
        let result = schema
            .execute(
                "{ block { cards { ... on SecretsCard { settings {
                variables { name environment sources { layer sourceName value } }
                secretNames uncollectedLayers
            } } } } }",
            )
            .await;
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert_eq!(
            result.data.into_json()?["block"]["cards"][1]["settings"],
            json!({
                "variables": [
                    {"name":"PORT","environment":"production","sources":[
                        {"layer":"helm","sourceName":"HTTP_PORT","value":"8080"}
                    ]},
                    {"name":"PORT","environment":"staging","sources":[
                        {"layer":"docker","sourceName":"PORT","value":"8080"},
                        {"layer":"helm","sourceName":"HTTP_PORT","value":"9090"}
                    ]}
                ],
                "secretNames":["DECLARED_ONLY","TOKEN"],
                "uncollectedLayers":["runtime"]
            })
        );
        Ok(())
    }
}
