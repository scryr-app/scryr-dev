//! Attach organization-scoped evidence while retaining the authored declarations.

use crystal_core::graphql_types::{
    HealthChecksObservation, SecretRequirementStatus, secret_requirements,
};
use crystal_core::persistence::{self, DatabasePool};
use crystal_core::reports::{ReportData, SecretStatus};
use serde_json::{Map, Value};
use std::collections::HashMap;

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
    block.remove("missingHealthCollections");
    block.remove("secretStatuses");

    let (health, missing) = attach_health_checks(pool, org, block, revision).await?;
    let secrets = attach_secret_statuses(pool, org, block).await?;
    if !health.is_empty() {
        block.insert(
            "healthChecks".into(),
            serde_json::to_value(health).map_err(|error| error.to_string())?,
        );
    }
    if !missing.is_empty() {
        block.insert("missingHealthCollections".into(), Value::from(missing));
    }
    if !secrets.is_empty() {
        block.insert(
            "secretStatuses".into(),
            serde_json::to_value(secrets).map_err(|error| error.to_string())?,
        );
    }
    Ok(())
}

fn collections<'a>(
    block: &'a Map<String, Value>,
    provider: &'a str,
) -> impl Iterator<Item = &'a str> {
    block
        .get("collections")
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
    for name in collections(block, "health") {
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
    if let Some(collection) = collections(block, "secret-presence").next()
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
                    collection,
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
            "collections":[{"name":"checks","provider":"health"},
                           {"name":"tests","provider":"health"},
                           {"name":"secrets","provider":"secret-presence"}],
            "secrets":[{"name":"TOKEN","environment":"staging"},{"name":"TOKEN","environment":"prod"}],
            "healthChecks":[{"commitSha":"forged"}],
            "missingHealthCollections":["forged"],
            "secretStatuses":[{"name":"TOKEN","environment":"prod","status":"available"}],
        });
        attach_card_history(&pool, "other-org", &mut block, Some(&revision)).await?;
        assert!(block.get("healthChecks").is_none());
        assert_eq!(
            block["missingHealthCollections"],
            json!(["checks", "tests"])
        );
        assert_eq!(block["secretStatuses"][0]["status"], "unknown");
        assert_eq!(block["secretStatuses"][1]["status"], "unknown");

        attach_card_history(&pool, "org", &mut block, Some(&revision)).await?;
        let schema = Schema::build(CardQuery(block), EmptyMutation, EmptySubscription).finish();
        let result = schema
            .execute(
                "{ block { cards { __typename
                ... on HealthCard { type missingCollections checks { name commitSha checks { category status } } }
                ... on SecretsCard { type requirements { environment status } }
            } } }",
            )
            .await;
        assert!(result.errors.is_empty(), "{:?}", result.errors);
        assert_eq!(
            result.data.into_json()?,
            json!({"block":{"cards":[
                {"__typename":"HealthCard","type":"HEALTH","missingCollections":["tests"],"checks":[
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
}
