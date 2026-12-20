//! GraphQL root resolvers.

use crate::auth::require_authenticated_request;
use crate::generated_manifest_graphql::GeneratedManifestMutationRoot;
use crate::health::run_healthcheck;
use crate::state::AppState;
use async_graphql::Object;
use crystal_core::graphql_types::{
    Block, HealthStatus, PerformanceObservation, PerformanceResult, ScryrMap, SecurityObservation,
    SecurityResult, VerificationObservation, VerificationResult,
};
use crystal_core::persistence;
use crystal_core::reports::{Report, ReportData};
use serde_json::Value;

/// Attach durable workflow history to the generated block without rewriting its artifact.
async fn attach_action_history(
    pool: &persistence::DatabasePool,
    clerk_org_id: &str,
    raw_json: &mut serde_json::Value,
) -> Result<(), String> {
    let Some(manifest_id) = raw_json
        .get("manifestId")
        .and_then(serde_json::Value::as_str)
    else {
        return Ok(());
    };
    let history = persistence::read_action_history(pool, clerk_org_id, manifest_id, 100, 0).await?;
    let Some(last_build) = history.runs.first().map(|run| run.updated_at) else {
        return Ok(());
    };
    let status = history.build_status();
    let cicd = raw_json
        .as_object_mut()
        .ok_or("generated manifest block must be an object")?
        .entry("cicd")
        .or_insert_with(|| serde_json::json!({}));
    let cicd = cicd
        .as_object_mut()
        .ok_or("generated manifest cicd section must be an object")?;
    cicd.insert(
        "githubActions".into(),
        serde_json::to_value(history).map_err(|error| error.to_string())?,
    );
    cicd.insert("lastBuild".into(), serde_json::json!(last_build));
    if let Some(status) = status {
        cicd.insert("buildStatus".into(), serde_json::json!(status));
    } else {
        cicd.remove("buildStatus");
    }
    Ok(())
}

/// Attach validated delivery evidence only for the declared repository and active organization.
async fn attach_delivery_history(
    pool: &persistence::DatabasePool,
    clerk_org_id: &str,
    raw_json: &mut serde_json::Value,
) -> Result<(), String> {
    // Observations are server-owned. Never trust an embedded manifest snapshot.
    if let Some(object) = raw_json.as_object_mut() {
        object.remove("deliverySnapshot");
    }
    let Some(config) = raw_json.get("delivery").filter(|v| !v.is_null()) else {
        return Ok(());
    };
    let config: crystal_core::delivery::GitHubDelivery =
        serde_json::from_value(config.clone()).map_err(|e| e.to_string())?;
    config.validate()?;
    let manifest_id = raw_json
        .get("manifestId")
        .and_then(serde_json::Value::as_str)
        .ok_or("delivery requires a stable manifestId")?;
    if let Some(snapshot) =
        persistence::read_delivery_snapshot(pool, clerk_org_id, manifest_id).await?
        && snapshot.host == config.repository.host
        && snapshot.repository == format!("{}/{}", config.repository.owner, config.repository.name)
        && snapshot.configuration.as_ref().is_some_and(|observed| {
            serde_json::to_value(observed).ok() == serde_json::to_value(&config).ok()
        })
    {
        snapshot.validate_for_manifest(manifest_id)?;
        raw_json
            .as_object_mut()
            .ok_or("manifest must be an object")?
            .insert(
                "deliverySnapshot".into(),
                serde_json::to_value(snapshot).map_err(|e| e.to_string())?,
            );
    }
    Ok(())
}

/// Attach each declared `JUnit` suite independently, scoped to the diagram commit.
async fn attach_verification_history(
    pool: &persistence::DatabasePool,
    clerk_org_id: &str,
    raw_json: &mut Value,
    revision: Option<&str>,
) -> Result<(), String> {
    let Some(block) = raw_json.as_object_mut() else {
        return Ok(());
    };
    block.remove("verificationResult");
    block.remove("verificationResults");
    let legacy = block.get("verification").and_then(Value::as_object);
    let suites = block
        .get("collectors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|collector| collector["provider"] == "junit")
        .filter(|collector| {
            legacy.is_some() || collector["reportPath"].is_string() || collector["job"].is_string()
        });
    let mut results = Vec::new();
    for suite in suites {
        let name = suite["name"]
            .as_str()
            .ok_or("JUnit collector requires a name")?;
        let id = block
            .get("manifestId")
            .and_then(Value::as_str)
            .ok_or("verification requires a stable manifestId")?;
        let report =
            persistence::read_verification_report(pool, clerk_org_id, id, name, revision).await?;
        results.push(VerificationResult {
            name: suite["label"].as_str().unwrap_or(name).to_owned(),
            connection: legacy
                .and_then(|config| config.get("connection"))
                .and_then(Value::as_str)
                .map(str::to_owned),
            result: report.and_then(verification_observation).map(Box::new),
        });
    }
    if !results.is_empty() {
        let (key, value) = if legacy.is_some() {
            ("verificationResult", serde_json::to_value(results.first()))
        } else {
            ("verificationResults", serde_json::to_value(results))
        };
        block.insert(key.into(), value.map_err(|error| error.to_string())?);
    }
    Ok(())
}

/// Attach an organization-owned scan without trusting uploaded manifest observations.
async fn attach_security_history(
    pool: &persistence::DatabasePool,
    clerk_org_id: &str,
    raw_json: &mut Value,
    revision: Option<&str>,
) -> Result<(), String> {
    let Some(block) = raw_json.as_object_mut() else {
        return Ok(());
    };
    block.remove("securityResult");
    block.remove("securityResults");
    let collectors = block
        .get("collectors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|collector| {
            let source = crystal_core::reports::security_collector_source(collector)?;
            Some((collector, source))
        });
    let mut results = Vec::new();
    for (collector, source) in collectors {
        if source == "trivy"
            && !collector["reportPath"].is_string()
            && !block.get("security").is_some_and(Value::is_object)
        {
            continue;
        }
        let name = collector["name"]
            .as_str()
            .ok_or("Security collector requires a name")?;
        let manifest_id = block
            .get("manifestId")
            .and_then(Value::as_str)
            .ok_or("security requires a stable manifestId")?;
        let report = persistence::read_security_report(
            pool,
            clerk_org_id,
            manifest_id,
            name,
            source,
            revision,
        )
        .await?;
        results.push(SecurityResult {
            name: name.to_owned(),
            source: source.to_owned(),
            result: report.and_then(security_observation),
        });
    }
    if !results.is_empty() {
        block.insert(
            "securityResult".into(),
            serde_json::to_value(results.first()).map_err(|e| e.to_string())?,
        );
        block.insert(
            "securityResults".into(),
            serde_json::to_value(results).map_err(|e| e.to_string())?,
        );
    }
    Ok(())
}

fn security_observation(
    (report, raw_report_id): (Report, Option<String>),
) -> Option<SecurityObservation> {
    let ReportData::Security {
        findings,
        target,
        image_digest,
        ..
    } = report.data
    else {
        return None;
    };
    Some(SecurityObservation {
        raw_report_id,
        commit_sha: report.commit_sha,
        observed_at: report.observed_at.to_rfc3339(),
        report_url: report.report_url.filter(|value| is_report_link(value)),
        target,
        image_digest,
        findings,
    })
}

/// Attach durable load-test evidence to the declared workflow and environment.
async fn attach_performance_history(
    pool: &persistence::DatabasePool,
    clerk_org_id: &str,
    raw_json: &mut Value,
    revision: Option<&str>,
) -> Result<(), String> {
    let Some(block) = raw_json.as_object_mut() else {
        return Ok(());
    };
    block.remove("performanceResult");
    let Some(config) = block.get("performance").and_then(Value::as_object) else {
        return Ok(());
    };
    let Some(name) = block
        .get("collectors")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|collector| collector["provider"] == "k6")
        .and_then(|collector| collector["name"].as_str())
    else {
        return Ok(());
    };
    let manifest_id = block
        .get("manifestId")
        .and_then(Value::as_str)
        .ok_or("performance requires a stable manifestId")?;
    let scenario = config
        .get("scenario")
        .and_then(Value::as_str)
        .ok_or("performance requires a scenario")?;
    let environment = config
        .get("environment")
        .and_then(Value::as_str)
        .ok_or("performance requires an environment")?;
    let result = persistence::read_performance_report(
        pool,
        clerk_org_id,
        manifest_id,
        name,
        scenario,
        environment,
        revision,
    )
    .await?
    .and_then(performance_observation);
    let performance = PerformanceResult {
        name: name.to_owned(),
        scenario: scenario.to_owned(),
        environment: environment.to_owned(),
        result,
    };
    block.insert(
        "performanceResult".into(),
        serde_json::to_value(performance).map_err(|error| error.to_string())?,
    );
    Ok(())
}

fn performance_observation(report: Report) -> Option<PerformanceObservation> {
    let ReportData::Performance { metrics, .. } = report.data else {
        return None;
    };
    Some(PerformanceObservation {
        commit_sha: report.commit_sha?,
        observed_at: report.observed_at.to_rfc3339(),
        run_id: Some(report.run_id),
        report_url: report.report_url.filter(|value| is_report_link(value)),
        metrics,
    })
}

fn is_report_link(value: &str) -> bool {
    url::Url::parse(value).is_ok_and(|url| {
        matches!(url.scheme(), "https" | "http")
            && url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

/// Project stored evidence into GraphQL-safe counts and a browser-safe report link.
fn verification_observation(report: Report) -> Option<VerificationObservation> {
    let ReportData::Tests {
        passing,
        failing,
        errors,
        skipped,
        cases,
        ..
    } = report.data
    else {
        return None;
    };
    Some(VerificationObservation {
        cases,
        passing: i32::try_from(passing).ok()?,
        failing: i32::try_from(failing).ok()?,
        errors: i32::try_from(errors).ok()?,
        skipped: i32::try_from(skipped).ok()?,
        commit_sha: report.commit_sha,
        observed_at: report.observed_at.to_rfc3339(),
        report_url: report.report_url.filter(|value| is_report_link(value)),
    })
}

/// Root query type for GraphQL schema.
pub(crate) struct QueryRoot;

#[Object]
impl QueryRoot {
    /// Stable manifest IDs with collectors currently running in the active organization.
    async fn active_collector_manifest_ids(
        &self,
        ctx: &async_graphql::Context<'_>,
    ) -> async_graphql::Result<Vec<String>> {
        let context = ctx.data::<crystal_core::manifest::ManifestRequestContext>()?;
        let pool = crate::collector_activity::pool(ctx).await?;
        persistence::active_collector_manifest_ids(pool, &context.clerk_org_id)
            .await
            .map_err(async_graphql::Error::new)
    }

    /// Read the selected diagram's complete source document.
    async fn manifest_document(
        &self,
        ctx: &async_graphql::Context<'_>,
        identifier: String,
    ) -> async_graphql::Result<
        async_graphql::Json<crystal_core::persistence::documents::ManifestDocument>,
    > {
        let context = ctx.data::<crystal_core::manifest::ManifestRequestContext>()?;
        let state = ctx.data::<AppState>()?;
        if state.auth_mode == crate::state::AuthMode::Demo {
            return Err(async_graphql::Error::new("Source unavailable in the demo"));
        }
        crate::samples::ensure_samples(state, context)
            .await
            .map_err(async_graphql::Error::new)?;
        if state.auth_mode == crate::state::AuthMode::Local
            && !ctx
                .data_opt::<crate::editor::EditorRequestAllowed>()
                .is_some_and(|v| v.0)
        {
            return Err(async_graphql::Error::new(
                "Local editor requests require the server's own origin",
            ));
        }
        let editor = ctx.data::<crate::editor::EditorService>()?;
        editor
            .read(&state.db_pool, context, &identifier)
            .await
            .map(async_graphql::Json)
            .map_err(async_graphql::Error::new)
    }
    /// Execute a named local declaration without persisting a diagram.
    async fn manifest_query(
        &self,
        ctx: &async_graphql::Context<'_>,
        source: async_graphql::Json<serde_json::Value>,
        name: String,
    ) -> Result<async_graphql::Json<serde_json::Value>, String> {
        let auth = require_authenticated_request(ctx).map_err(|error| error.message)?;
        if matches!(auth, crate::auth::AuthenticatedRequest::Demo(_)) {
            return Err("Custom queries unavailable in the demo".into());
        }
        let context = auth.manifest_request_context()?;
        let metrics = ctx
            .data::<crate::runtime_metrics::RuntimeMetrics>()
            .map_err(|e| e.message)?;
        metrics
            .query(&context.clerk_org_id, &source.0, &name)
            .await
            .map(async_graphql::Json)
    }

    /// Fetch configured runtime metrics once when opening a diagram. Block polling never calls this.
    async fn diagram_metrics(
        &self,
        ctx: &async_graphql::Context<'_>,
        scry_identifier: Option<String>,
        sample: Option<String>,
    ) -> Result<async_graphql::Json<serde_json::Value>, String> {
        let auth = require_authenticated_request(ctx).map_err(|error| error.message)?;
        let context = auth.manifest_request_context()?;
        let state = ctx.data::<AppState>().map_err(|e| e.message)?;
        crate::samples::ensure_samples(state, &context).await?;
        let manifests = if let Some(id) = scry_identifier.as_deref().filter(|s| !s.is_empty()) {
            persistence::read_generated_manifest_json_by_scry_identifier(
                &state.db_pool,
                &context.clerk_org_id,
                id,
            )
            .await?
        } else {
            persistence::read_generated_manifest_json(
                &state.db_pool,
                &context.clerk_org_id,
                sample.as_deref().or(state.sample.as_deref()),
            )
            .await?
        };
        let metrics = ctx
            .data::<crate::runtime_metrics::RuntimeMetrics>()
            .map_err(|e| e.message)?;
        Ok(async_graphql::Json(
            metrics.load(&context.clerk_org_id, &manifests).await,
        ))
    }

    /// Download the original JSON for an immutable, organization-owned scan.
    async fn raw_security_report(
        &self,
        ctx: &async_graphql::Context<'_>,
        id: String,
    ) -> async_graphql::Result<Option<String>> {
        let context = ctx.data::<crystal_core::manifest::ManifestRequestContext>()?;
        let pool = ctx.data::<persistence::DatabasePool>()?;
        persistence::read_raw_security_report(pool, &context.clerk_org_id, &id)
            .await
            .map_err(async_graphql::Error::new)
    }

    /// Read operational observations for the active organization.
    async fn report_history(
        &self,
        ctx: &async_graphql::Context<'_>,
        manifest_id: String,
        #[graphql(default = 100)] limit: u32,
        #[graphql(default = 0)] offset: u32,
    ) -> async_graphql::Result<async_graphql::Json<Vec<crystal_core::reports::Report>>> {
        let context = ctx.data::<crystal_core::manifest::ManifestRequestContext>()?;
        let pool = ctx.data::<persistence::DatabasePool>()?;
        persistence::read_reports(pool, &context.clerk_org_id, &manifest_id, limit, offset)
            .await
            .map(async_graphql::Json)
            .map_err(async_graphql::Error::new)
    }

    /// Read complete workflow attempts, newest first, scoped to the active organization.
    async fn action_history(
        &self,
        ctx: &async_graphql::Context<'_>,
        manifest_id: String,
        #[graphql(default = 100)] limit: u32,
        #[graphql(default = 0)] offset: u32,
    ) -> async_graphql::Result<async_graphql::Json<crystal_core::action_history::GithubActionsLog>>
    {
        let context = ctx
            .data::<crystal_core::manifest::ManifestRequestContext>()
            .map_err(|_| async_graphql::Error::new("request is missing active organization"))?;
        let pool = ctx.data::<persistence::DatabasePool>()?;
        persistence::read_action_history(pool, &context.clerk_org_id, &manifest_id, limit, offset)
            .await
            .map(async_graphql::Json)
            .map_err(async_graphql::Error::new)
    }

    async fn health(&self, ctx: &async_graphql::Context<'_>) -> HealthStatus {
        let state = match ctx.data::<AppState>() {
            Ok(state) => state,
            Err(error) => {
                let message = error.message;
                return HealthStatus {
                    status: "error".to_string(),
                    database_ok: false,
                    database_message: message,
                };
            }
        };

        run_healthcheck(state).await
    }

    /// Lists persisted Scryr maps available in the configured database.
    async fn scryr_maps(&self, ctx: &async_graphql::Context<'_>) -> Result<Vec<ScryrMap>, String> {
        let auth = require_authenticated_request(ctx).map_err(|error| error.message)?;
        let request_context = auth.manifest_request_context()?;
        let state = ctx.data::<AppState>().map_err(|e| e.message)?;
        let pool = &state.db_pool;

        crate::samples::ensure_samples(state, &request_context).await?;

        persistence::list_generated_manifest_maps(pool, &request_context.clerk_org_id)
            .await
            .map_err(String::from)
    }

    /// Loads and returns blocks from generated manifest artifacts in the configured database.
    /// Pass `scry_identifier` to load an exact Scryr map, or `sample` for legacy lookup.
    async fn blocks(
        &self,
        ctx: &async_graphql::Context<'_>,
        scry_identifier: Option<String>,
        sample: Option<String>,
    ) -> Result<Vec<Block>, String> {
        let auth = require_authenticated_request(ctx).map_err(|error| error.message)?;
        let request_context = auth.manifest_request_context()?;
        let state = ctx.data::<AppState>().map_err(|e| e.message)?;
        let pool = &state.db_pool;
        crate::samples::ensure_samples(state, &request_context).await?;
        let (raw_json, revision) = if let Some(scry_identifier) = scry_identifier
            .as_deref()
            .filter(|identifier| !identifier.trim().is_empty())
        {
            persistence::read_generated_manifest_with_revision(
                pool,
                &request_context.clerk_org_id,
                scry_identifier,
            )
            .await?
        } else {
            // Query-level `sample` overrides the server-level default.
            let resolved = sample.as_deref().or(state.sample.as_deref());
            (
                persistence::read_generated_manifest_json(
                    pool,
                    &request_context.clerk_org_id,
                    resolved,
                )
                .await?,
                None,
            )
        };

        // Operational history is stored separately so reports never rewrite generated artifacts.
        // Enrich the response copy that the map already polls every 30 seconds.
        let mut blocks = Vec::new();
        if let Some(items) = raw_json.as_array() {
            for item in items {
                let mut item = item.clone();
                attach_action_history(pool, &request_context.clerk_org_id, &mut item).await?;
                attach_delivery_history(pool, &request_context.clerk_org_id, &mut item).await?;
                attach_verification_history(
                    pool,
                    &request_context.clerk_org_id,
                    &mut item,
                    revision.as_deref(),
                )
                .await?;
                attach_security_history(
                    pool,
                    &request_context.clerk_org_id,
                    &mut item,
                    revision.as_deref(),
                )
                .await?;
                attach_performance_history(
                    pool,
                    &request_context.clerk_org_id,
                    &mut item,
                    revision.as_deref(),
                )
                .await?;
                crate::card_history::attach_card_history(
                    pool,
                    &request_context.clerk_org_id,
                    &mut item,
                    revision.as_deref(),
                )
                .await?;
                blocks.push(Block { raw_json: item });
            }
        }

        Ok(blocks)
    }
}

/// Root mutation type for GraphQL schema.
pub(crate) type MutationRoot = GeneratedManifestMutationRoot;

/// Root subscription type for GraphQL schema.
pub(crate) type SubscriptionRoot = async_graphql::EmptySubscription;

#[cfg(test)]
mod tests {
    use super::attach_action_history;
    use crystal_core::{
        action_history::GithubActionRun,
        manifest::ManifestRequestContext,
        persistence::{self, DatabasePool},
        reports::{Report, ReportData},
    };
    use serde_json::json;

    async fn check_job_card(
        pool: &DatabasePool,
        mut block: serde_json::Value,
        revision: &str,
    ) -> Result<(), Box<dyn std::error::Error>> {
        block["collectors"] = json!([{"name":"contracts","provider":"junit","job":"web_ci"}]);
        super::attach_verification_history(pool, "a", &mut block, Some(revision)).await?;
        assert_eq!(block["verificationResults"][0]["result"]["passing"], 2);
        let job_schema = async_graphql::Schema::new(
            super::Block { raw_json: block },
            async_graphql::EmptyMutation,
            async_graphql::EmptySubscription,
        );
        let response = job_schema.execute("{ cards { __typename ... on HealthCard { verification { name result { passing } } } } }").await;
        assert_eq!(
            response.data.into_json()?["cards"][1]["verification"],
            json!({"name":"contracts","result":{"passing":2}})
        );
        Ok(())
    }

    #[tokio::test]
    async fn verification_uses_the_declared_suite_and_organization()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::sqlite(sqlite);
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "a".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let revision = "a".repeat(40);
        let cases = json!([
            {"suite":"Orders","name":"adds item","status":"passed","durationSeconds":0.8,"output":null},
            {"suite":"Orders","name":"removes item","status":"passed","durationSeconds":null,"output":null},
            {"suite":"Orders","name":"rejects invalid item","status":"failed","durationSeconds":0.4,"output":"Expected valid item\nReceived invalid item"}
        ]);
        let report = Report {
            schema_version: 1,
            source: "junit".into(),
            scope: "contracts".into(),
            run_id: "1".into(),
            attempt: 1,
            commit_sha: Some(revision.clone()),
            branch: None,
            observed_at: "2026-01-01T12:00:00Z".parse()?,
            report_url: Some("https://example.test/test-run".into()),
            data: ReportData::Tests {
                passing: 2,
                failing: 1,
                errors: 0,
                skipped: 0,
                duration: 1.2,
                cases: serde_json::from_value(cases.clone())?,
            },
        };
        persistence::record_report(&pool, &context, "api", report.clone()).await?;
        let newer_unrelated = Report {
            scope: "unrelated".into(),
            observed_at: "2026-01-02T12:00:00Z".parse()?,
            ..report
        };
        persistence::record_report(&pool, &context, "api", newer_unrelated).await?;
        let mut block = json!({
            "manifestId": "api",
            "verification": {"reportPath":"tests.xml", "connection":"Billing"},
            "collectors": [{"name":"contracts", "provider":"junit"}],
            "verificationResult": {"result":{"passing":99}}
        });

        super::attach_verification_history(&pool, "b", &mut block, Some(&revision)).await?;
        assert_eq!(
            block["verificationResult"],
            json!({"name":"contracts", "connection":"Billing", "result":null})
        );
        super::attach_verification_history(&pool, "a", &mut block, Some(&revision)).await?;
        assert_eq!(
            block["verificationResult"]["result"],
            json!({
                "passing":2, "failing":1, "errors":0, "skipped":0,
                "cases":cases, "commitSha":revision, "observedAt":"2026-01-01T12:00:00+00:00",
                "reportUrl":"https://example.test/test-run"
            })
        );
        super::attach_verification_history(&pool, "a", &mut block, Some(&"b".repeat(40))).await?;
        assert!(block["verificationResult"]["result"].is_null());
        block["verification"] = serde_json::Value::Null;
        super::attach_verification_history(&pool, "a", &mut block, None).await?;
        assert!(block.get("verificationResult").is_none());
        check_job_card(&pool, block.clone(), &revision).await?;
        block["collectors"] = json!([
            {"name":"contracts","provider":"junit","label":"Unit tests","reportPath":"unit.xml"},
            {"name":"browser","provider":"junit","label":"Playwright","reportPath":"browser.xml"}
        ]);
        super::attach_verification_history(&pool, "a", &mut block, Some(&revision)).await?;
        let schema = async_graphql::Schema::new(
            super::Block { raw_json: block },
            async_graphql::EmptyMutation,
            async_graphql::EmptySubscription,
        );
        let response = schema.execute("{
            cards {
                __typename
                ... on HealthCard {
                    type
                    verification { name result { passing cases { name suite status durationSeconds output } } }
                }
            }
        }").await;
        assert!(response.errors.is_empty(), "{:?}", response.errors);
        assert_eq!(
            response.data.into_json()?,
            json!({"cards": [
                {"__typename":"InfoCard"},
                {"__typename":"HealthCard","type":"HEALTH","verification":{"name":"Unit tests","result":{"passing":2,"cases":cases}}},
                {"__typename":"HealthCard","type":"HEALTH","verification":{"name":"Playwright","result":null}}
            ]})
        );
        Ok(())
    }

    async fn check_raw_export(
        pool: &DatabasePool,
        result: &serde_json::Value,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let id = result["rawReportId"].as_str().ok_or("missing export id")?;
        assert_eq!(
            persistence::read_raw_security_report(pool, "a", id)
                .await?
                .as_deref(),
            Some("{  \"scannerOnly\": true }\n")
        );
        assert!(
            persistence::read_raw_security_report(pool, "b", id)
                .await?
                .is_none()
        );
        Ok(())
    }

    #[tokio::test]
    async fn security_prefers_the_diagram_revision_and_isolates_organizations()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::sqlite(sqlite);
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "a".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let revision = "a".repeat(40);
        let newer = "b".repeat(40);
        let report = Report {
            schema_version: 1,
            source: "trivy".into(),
            scope: "security-scan".into(),
            run_id: "1".into(),
            attempt: 1,
            commit_sha: Some(revision.clone()),
            branch: None,
            observed_at: "2026-01-01T12:00:00Z".parse()?,
            report_url: None,
            data: ReportData::Security {
                raw_report: Some("{  \"scannerOnly\": true }\n".into()),
                findings: vec![],
                target: None,
                image_digest: None,
            },
        };
        persistence::record_report(&pool, &context, "api", report.clone()).await?;
        persistence::record_report(
            &pool,
            &context,
            "api",
            Report {
                commit_sha: Some(newer.clone()),
                observed_at: "2026-01-02T12:00:00Z".parse()?,
                ..report
            },
        )
        .await?;
        persistence::record_report(
            &pool,
            &context,
            "api",
            Report {
                schema_version: 1,
                source: "github-dependabot".into(),
                scope: "github".into(),
                run_id: "3".into(),
                attempt: 1,
                commit_sha: None,
                branch: None,
                observed_at: "2026-01-03T12:00:00Z".parse()?,
                report_url: None,
                data: ReportData::Security {
                    raw_report: None,
                    findings: vec![],
                    target: None,
                    image_digest: None,
                },
            },
        )
        .await?;
        let mut block = json!({
            "manifestId": "api",
            "security": {"reportPath":"trivy.json"},
            "collectors": [
                {"name":"security-scan", "provider":"trivy"},
                {"name":"github","provider":"github-vulnerabilities"},
                {"name":"sarif","provider":"sarif","reportPath":"scan.sarif"}
            ],
            "securityResult": {"result":{"findings":[]}}
        });
        super::attach_security_history(&pool, "b", &mut block, Some(&revision)).await?;
        assert!(block["securityResult"]["result"].is_null());
        super::attach_security_history(&pool, "a", &mut block, Some(&revision)).await?;
        assert_eq!(block["securityResult"]["result"]["commitSha"], revision);
        assert_eq!(block["securityResult"]["result"]["findings"], json!([]));
        check_raw_export(&pool, &block["securityResult"]["result"]).await?;
        assert_eq!(block["securityResults"][0], block["securityResult"]);
        assert_eq!(block["securityResults"][1]["source"], "github-dependabot");
        assert_eq!(block["securityResults"][1]["result"]["findings"], json!([]));
        assert!(block["securityResults"][1]["result"]["commitSha"].is_null());
        assert!(block["securityResults"][2]["result"].is_null());
        super::attach_security_history(&pool, "a", &mut block, None).await?;
        assert_eq!(block["securityResult"]["result"]["commitSha"], newer);
        Ok(())
    }

    #[tokio::test]
    async fn performance_prefers_the_tested_revision_and_matches_workflow_and_environment()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::sqlite(sqlite);
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "a".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let revision = "a".repeat(40);
        let newer = "b".repeat(40);
        let report = Report {
            schema_version: 1,
            source: "k6".into(),
            scope: "checkout-load".into(),
            run_id: "1".into(),
            attempt: 1,
            commit_sha: Some(revision.clone()),
            branch: None,
            observed_at: "2026-01-01T12:00:00Z".parse()?,
            report_url: Some("https://example.com/runs/1".into()),
            data: ReportData::Performance {
                scenario: "Checkout".into(),
                environment: "staging".into(),
                metrics: crystal_core::reports::PerformanceMetrics {
                    requests_per_second: 20.0,
                    p95_ms: 680.0,
                    p95_limit_ms: 400.0,
                    error_rate: 0.002,
                    error_rate_limit: 0.01,
                },
            },
        };
        persistence::record_report(&pool, &context, "api", report.clone()).await?;
        persistence::record_report(
            &pool,
            &context,
            "api",
            Report {
                commit_sha: Some(newer.clone()),
                observed_at: "2026-01-02T12:00:00Z".parse()?,
                ..report
            },
        )
        .await?;
        let mut block = json!({
            "manifestId": "api",
            "performance": {"scenario":"Checkout","environment":"staging"},
            "collectors": [{"name":"checkout-load","provider":"k6"}],
            "performanceResult": {"result":{"commitSha":"untrusted"}}
        });
        super::attach_performance_history(&pool, "b", &mut block, Some(&revision)).await?;
        assert!(block["performanceResult"]["result"].is_null());
        super::attach_performance_history(&pool, "a", &mut block, Some(&revision)).await?;
        let result = &block["performanceResult"]["result"];
        assert_eq!(result["commitSha"], revision);
        assert_eq!(result["metrics"]["p95Ms"], 680.0);
        assert_eq!(result["reportUrl"], "https://example.com/runs/1");
        super::attach_performance_history(&pool, "a", &mut block, None).await?;
        assert!(block["performanceResult"]["result"].is_null());
        for (field, value) in [("environment", "preview"), ("scenario", "Login")] {
            let mut reconfigured = block.clone();
            reconfigured["performance"][field] = json!(value);
            super::attach_performance_history(&pool, "a", &mut reconfigured, None).await?;
            assert!(reconfigured["performanceResult"]["result"].is_null());
        }
        Ok(())
    }

    #[tokio::test]
    async fn durable_action_history_enriches_generated_blocks()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::sqlite(sqlite.clone());
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "org".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let run: GithubActionRun = serde_json::from_value(serde_json::json!({
            "host": "github.com", "repositoryId": 123, "repository": "example/api",
            "workflowId": 42, "workflowName": "CI", "runId": 12345, "runAttempt": 1,
            "headBranch": "main", "headSha": "abcdef",
            "htmlUrl": "https://github.com/example/api/actions/runs/12345",
            "status": "completed", "conclusion": "success",
            "createdAt": "2026-09-08T10:00:00Z", "updatedAt": "2026-09-08T10:02:00Z"
        }))?;
        persistence::record_action_run(
            &pool,
            &context,
            "services/api",
            run,
            Some("delivery".into()),
            "webhook",
        )
        .await?;

        let mut block = serde_json::json!({
            "manifestId": "services/api",
            "cicd": {"platform": "github_actions"}
        });
        attach_action_history(&pool, "org", &mut block).await?;
        assert_eq!(block["cicd"]["buildStatus"], "passing");
        assert_eq!(block["cicd"]["lastBuild"], "2026-09-08T10:02:00Z");
        assert_eq!(block["cicd"]["githubActions"]["runs"][0]["runId"], 12345);

        sqlite.close().await;
        Ok(())
    }
    #[tokio::test]
    async fn delivery_history_cannot_cross_organizations_or_configuration_changes()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await?;
        let pool = DatabasePool::sqlite(sqlite.clone());
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "a".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let configuration: crystal_core::delivery::GitHubDelivery =
            serde_json::from_value(serde_json::json!({
                "kind":"github", "repository":{"host":"github.com","owner":"example","name":"api"},
                "builds":{"workflow":".github/workflows/build.yml","artifactNames":[]},
                "releases":{"includeDrafts":false,"includePrereleases":false}, "environments":[]
            }))?;
        let mut snapshot = crystal_core::delivery::DeliverySnapshot::new(
            "github.com".into(),
            "example/api".into(),
        );
        snapshot.configuration = Some(configuration.clone());
        let report = crystal_core::reports::Report {
            schema_version: 1,
            source: "github".into(),
            scope: "github.com/example/api".into(),
            run_id: "1".into(),
            attempt: 1,
            commit_sha: None,
            branch: None,
            observed_at: snapshot.observed_at,
            report_url: None,
            data: crystal_core::reports::ReportData::Delivery {
                snapshot: Box::new(snapshot),
            },
        };
        persistence::record_report(&pool, &context, "api", report).await?;
        let mut block = serde_json::json!({"manifestId":"api","delivery":configuration,"deliverySnapshot":{"untrusted":true}});
        super::attach_delivery_history(&pool, "b", &mut block).await?;
        assert!(block.get("deliverySnapshot").is_none());
        super::attach_delivery_history(&pool, "a", &mut block).await?;
        assert_eq!(block["deliverySnapshot"]["repository"], "example/api");
        block["delivery"]["builds"]["workflow"] = serde_json::json!(".github/workflows/other.yml");
        super::attach_delivery_history(&pool, "a", &mut block).await?;
        assert!(block.get("deliverySnapshot").is_none());
        sqlite.close().await;
        Ok(())
    }
}
