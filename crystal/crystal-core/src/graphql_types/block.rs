//! GraphQL block types backed by raw manifest JSON.
#![allow(clippy::unused_async_trait_impl)] // async-graphql requires async field resolvers.

use super::cards::{
    ArtifactsCard, Card, CardType, DeploymentsCard, HealthCard, InfoCard, MetricsCard, RuntimeCard,
    SecretsCard, VulnerabilitiesCard, resolved_cards,
};
use super::json_access::{section_string_or_top, section_value};
use async_graphql::{Enum, Object, SimpleObject};
use serde::Deserialize;
use serde_json::Value;

/// How a block relates to the target of a connection.
#[derive(Clone, Copy, Debug, Enum, Eq, PartialEq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConnectionType {
    /// API or RPC call.
    Calls,
    /// Build or runtime dependency.
    DependsOn,
    /// Polls, fetches, or reads data.
    PullsFrom,
    /// Writes data or sends a webhook.
    PushesTo,
    /// Publishes events to a topic or queue.
    PublishesTo,
    /// Receives events from a topic or stream.
    SubscribesTo,
    /// Copies state to a replica.
    ReplicatesTo,
    /// Synchronizes in both directions.
    SyncsWith,
    /// Opens a child diagram that details the declaring block.
    ContainsDiagram,
}

/// A declared relationship to another block or to a child diagram.
#[derive(SimpleObject)]
pub struct BlockConnection {
    /// A block name, or a diagram identifier for a child diagram connection.
    pub target: String,
    /// How the declaring block interacts with the target.
    pub kind: Option<ConnectionType>,
    /// Markdown explaining what the connection does.
    pub description: Option<String>,
}

/// `ScryrComponent` represents a parsed Pydantic model from Python.
/// The actual data is stored as JSON and exposed via GraphQL fields.
pub struct Block {
    /// The raw JSON representation of the component.
    pub raw_json: Value,
}

impl Block {
    fn card_data<T: serde::de::DeserializeOwned>(
        &self,
        key: &str,
    ) -> async_graphql::Result<Option<T>> {
        self.raw_json
            .get(key)
            .map(T::deserialize)
            .transpose()
            .map_err(|error| async_graphql::Error::new(error.to_string()))
    }

    fn delivery_config(&self) -> Result<Option<crate::delivery::GitHubDelivery>, String> {
        let Some(value) = self.raw_json.get("delivery").filter(|v| !v.is_null()) else {
            return Ok(None);
        };
        let config: crate::delivery::GitHubDelivery =
            serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
        config.validate()?;
        Ok(Some(config))
    }

    fn snapshot(&self) -> Result<Option<crate::delivery::DeliverySnapshot>, String> {
        let Some(value) = self
            .raw_json
            .get("deliverySnapshot")
            .filter(|v| !v.is_null())
        else {
            return Ok(None);
        };
        serde_json::from_value(value.clone())
            .map(Some)
            .map_err(|e| e.to_string())
    }
}

/// External reference associated with a block (e.g., repo, docs, dashboard).
#[derive(SimpleObject, Clone)]
pub struct Link {
    /// Human-readable name for the link target.
    pub site_name: Option<String>,
    /// URL of the target resource.
    pub http_url: Option<String>,
}

#[Object]
impl Block {
    /// Cards explicitly selected by the manifest or inferred from legacy sections.
    /// # Errors
    /// Rejects malformed card declarations and observations.
    pub async fn cards(&self) -> async_graphql::Result<Vec<Card>> {
        let kinds = resolved_cards(&self.raw_json).map_err(async_graphql::Error::new)?;
        let has_metrics = kinds.contains(&CardType::Metrics);
        let mut cards = Vec::with_capacity(kinds.len());
        for kind in kinds {
            let card = match kind {
                CardType::Info => Card::Info(InfoCard { r#type: kind }),
                CardType::Health => {
                    let suites: Option<Vec<super::VerificationResult>> =
                        self.card_data("verificationResults")?;
                    let has_suite_cards = suites.is_some();
                    for suite in suites.unwrap_or_default() {
                        cards.push(Card::Health(HealthCard {
                            r#type: kind,
                            verification: Some(suite),
                            performance: None,
                            checks: Vec::new(),
                            missing_collectors: Vec::new(),
                        }));
                    }
                    let health = HealthCard {
                        r#type: kind,
                        verification: if has_suite_cards {
                            None
                        } else {
                            self.card_data("verificationResult")?
                        },
                        performance: if has_metrics {
                            None
                        } else {
                            self.card_data("performanceResult")?
                        },
                        checks: self.card_data("healthChecks")?.unwrap_or_default(),
                        missing_collectors: self
                            .card_data("missingHealthCollectors")?
                            .unwrap_or_default(),
                    };
                    if has_suite_cards
                        && health.performance.is_none()
                        && health.checks.is_empty()
                        && health.missing_collectors.is_empty()
                    {
                        continue;
                    }
                    Card::Health(health)
                }
                CardType::Vulnerabilities => Card::Vulnerabilities(VulnerabilitiesCard {
                    r#type: kind,
                    security: self.card_data("securityResult")?,
                    reports: self.card_data("securityResults")?.unwrap_or_default(),
                }),
                CardType::Secrets => Card::Secrets(SecretsCard {
                    r#type: kind,
                    requirements: self.card_data("secretStatuses")?.unwrap_or_default(),
                    settings: self.card_data("settingEvidence")?.unwrap_or_default(),
                }),
                CardType::Artifacts => Card::Artifacts(ArtifactsCard { r#type: kind }),
                CardType::Deployments => Card::Deployments(DeploymentsCard { r#type: kind }),
                CardType::Runtime => Card::Runtime(
                    RuntimeCard::from_manifest(self.raw_json.get("localServices"))
                        .map_err(async_graphql::Error::new)?,
                ),
                CardType::Metrics => Card::Metrics(MetricsCard {
                    r#type: kind,
                    reports: self.card_data("metricsResults")?.unwrap_or_default(),
                    performance: self.card_data("performanceResult")?,
                }),
            };
            cards.push(card);
        }
        Ok(cards)
    }

    /// First declared `JUnit` collector and its observation for the diagram commit.
    /// # Errors
    /// Rejects malformed verification data.
    pub async fn verification(&self) -> async_graphql::Result<Option<super::VerificationResult>> {
        if let Some(first) = self.raw_json["verificationResults"].get(0) {
            return serde::Deserialize::deserialize(first)
                .map(Some)
                .map_err(|error: serde_json::Error| async_graphql::Error::new(error.to_string()));
        }
        self.card_data("verificationResult")
    }

    /// Declared vulnerability scan and its organization-scoped observation.
    /// # Errors
    /// Rejects malformed security data.
    pub async fn security(&self) -> async_graphql::Result<Option<super::SecurityResult>> {
        self.card_data("securityResult")
    }

    /// Declared load test and its organization-scoped observation.
    /// # Errors
    /// Rejects malformed performance data.
    pub async fn performance(&self) -> async_graphql::Result<Option<super::PerformanceResult>> {
        self.card_data("performanceResult")
    }

    /// Declarative GitHub delivery sources, without credentials or network access.
    /// # Errors
    /// Rejects an invalid persisted configuration.
    pub async fn delivery(&self) -> async_graphql::Result<Option<crate::delivery::GitHubDelivery>> {
        self.delivery_config().map_err(async_graphql::Error::new)
    }

    /// Latest organization-scoped delivery observation attached by the server.
    /// # Errors
    /// Rejects malformed persisted evidence.
    pub async fn delivery_snapshot(
        &self,
    ) -> async_graphql::Result<Option<crate::delivery::DeliverySnapshot>> {
        self.snapshot().map_err(async_graphql::Error::new)
    }

    /// Freshness and rollback eligibility evaluated at query time.
    /// # Errors
    /// Rejects malformed configuration or evidence.
    pub async fn delivery_assessments(
        &self,
    ) -> async_graphql::Result<Vec<crate::delivery::DeliveryAssessment>> {
        let Some(config) = self.delivery_config().map_err(async_graphql::Error::new)? else {
            return Ok(vec![]);
        };
        let snapshot = self.snapshot().map_err(async_graphql::Error::new)?;
        Ok(config.assess(snapshot.as_ref(), chrono::Utc::now()))
    }

    /// Stable Manifest identity used to attach operational history.
    pub async fn manifest_id(&self) -> Option<String> {
        self.raw_json
            .get("manifestId")
            .and_then(Value::as_str)
            .map(str::to_owned)
    }

    /// Recent GitHub workflow runs and their observed status history.
    pub async fn github_actions(&self) -> Option<async_graphql::Json<Value>> {
        self.raw_json
            .get("cicd")?
            .get("githubActions")
            .filter(|value| !value.is_null())
            .cloned()
            .map(async_graphql::Json)
    }

    /// Display name for the component (used as the block label).
    pub async fn name(&self) -> Option<String> {
        self.raw_json
            .get("name")
            .and_then(Value::as_str)
            .map(std::string::ToString::to_string)
    }

    /// Emoji or small icon string for the component.
    pub async fn icon(&self) -> Option<String> {
        block_icon(&self.raw_json)
    }

    /// Repository or source URL (also used by `GithubCard`).
    pub async fn source_code_url(&self) -> Option<String> {
        section_string_or_top(
            &self.raw_json,
            "github",
            "repoUrl",
            &["source_code_url", "sourceCodeUrl"],
        )
    }

    /// Short description of the component.
    pub async fn description(&self) -> Option<String> {
        section_string_or_top(&self.raw_json, "info", "description", &["description"])
    }

    /// Semver-like version string (e.g. "1.2.3").
    pub async fn version(&self) -> Option<String> {
        section_string_or_top(&self.raw_json, "info", "version", &["version"])
    }

    /// 1-based line number of the manifest assignment in the source file.
    pub async fn line_number(&self) -> Option<i32> {
        self.raw_json
            .get("line_number")
            .and_then(Value::as_i64)
            .and_then(|v| i32::try_from(v).ok())
    }

    /// Service classification (e.g. `public_api`, `worker`, `database`).
    pub async fn consumer_type(&self) -> Option<String> {
        self.raw_json
            .get("classification")
            .or_else(|| self.raw_json.get("consumer_type"))
            .and_then(Value::as_str)
            .map(std::string::ToString::to_string)
    }

    /// Programming languages used by the component.
    pub async fn languages(&self) -> Vec<String> {
        block_languages(&self.raw_json)
    }

    /// Web frameworks in use.
    pub async fn frameworks(&self) -> Vec<String> {
        self.raw_json
            .get("info")
            .and_then(|section| section.get("frameworks"))
            .or_else(|| self.raw_json.get("frameworks"))
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        // Handle both simple strings and nested arrays [language, framework].
                        item.as_str()
                            .map(std::string::ToString::to_string)
                            .or_else(|| {
                                item.as_array()
                                    .and_then(|arr| arr.get(1))
                                    .and_then(Value::as_str)
                                    .map(std::string::ToString::to_string)
                            })
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Hosting targets and Infrastructure as Code tools used for deployment.
    pub async fn deployments(&self) -> Vec<String> {
        block_deployments(&self.raw_json)
    }

    /// Owners responsible for this service.
    pub async fn owners(&self) -> Option<String> {
        block_owners(&self.raw_json)
    }

    /// Arbitrary tags for categorization and filtering.
    pub async fn tags(&self) -> Vec<String> {
        self.raw_json
            .get("tags")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_str().map(std::string::ToString::to_string))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Monitoring, tracing, and log aggregation tools.
    pub async fn metric_tools(&self) -> Vec<String> {
        block_metric_tools(&self.raw_json)
    }

    /// Documentation links with display name and URL.
    pub async fn docs(&self) -> Vec<Link> {
        block_info_links(&self.raw_json, "docs")
    }

    /// Website links with display name and URL.
    pub async fn website(&self) -> Vec<Link> {
        block_info_links(&self.raw_json, "website")
    }

    /// Returns the raw JSON as a string for debugging.
    pub async fn raw_json_string(&self) -> String {
        self.raw_json.to_string()
    }

    /// CI/CD pipeline platform (`github_actions`, `jenkins`, `circleci`, etc.).
    pub async fn cicd_tool(&self) -> Option<String> {
        section_string_or_top(
            &self.raw_json,
            "cicd",
            "platform",
            &["cicd_tool", "cicdTool"],
        )
    }

    /// Named connections to other components in the graph.
    pub async fn connections(&self) -> Vec<String> {
        block_connections(&self.raw_json)
            .filter(|connection| connection.kind != Some(ConnectionType::ContainsDiagram))
            .map(|connection| connection.target)
            .collect()
    }

    /// Typed relationships and descriptions for the block's connections.
    pub async fn connection_details(&self) -> Vec<BlockConnection> {
        block_connections(&self.raw_json).collect()
    }
}

fn block_info_links(raw_json: &Value, key: &str) -> Vec<Link> {
    section_value(raw_json, "info", key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .map(|link| Link {
            site_name: link
                .get("site_name")
                .and_then(Value::as_str)
                .map(str::to_owned),
            http_url: link
                .get("http_url")
                .and_then(Value::as_str)
                .map(str::to_owned),
        })
        .collect()
}

// Accept old persisted manifests at the read boundary. New list fields take
// precedence even when empty, so intentionally cleared values never reappear.
fn info_value<'a>(raw_json: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter()
        .find_map(|key| raw_json.get("info").and_then(|info| info.get(key)))
        .or_else(|| keys.iter().find_map(|key| raw_json.get(key)))
}

fn block_owners(raw_json: &Value) -> Option<String> {
    info_value(raw_json, &["owners"])
        .or_else(|| info_value(raw_json, &["ownerTeam", "owner_team"]))
        .and_then(Value::as_str)
        .map(str::to_owned)
}

fn unique_tools<'a>(values: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut result = Vec::new();
    for value in values {
        let value = match value.trim() {
            "" | "none" => continue,
            "sumologic" => "sumo_logic",
            other => other,
        };
        if !result.iter().any(|existing| existing == value) {
            result.push(value.to_owned());
        }
    }
    result
}

fn string_list(value: &Value) -> Vec<String> {
    unique_tools(
        value
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str),
    )
}

fn block_languages(raw_json: &Value) -> Vec<String> {
    if let Some(value) = info_value(raw_json, &["languages"]) {
        return string_list(value);
    }
    unique_tools(
        info_value(raw_json, &["language"])
            .and_then(Value::as_str)
            .into_iter(),
    )
}

fn block_deployments(raw_json: &Value) -> Vec<String> {
    if let Some(value) = info_value(raw_json, &["deployments"]) {
        return string_list(value);
    }
    let target = info_value(raw_json, &["deployment"]).and_then(|value| {
        value.as_str().or_else(|| {
            let tuple = value.as_array()?;
            let target = tuple.get(1)?.as_str()?;
            if tuple.first().and_then(Value::as_str) == Some("azure") && target == "batch" {
                Some("batch_azure")
            } else {
                Some(target)
            }
        })
    });
    let iac = info_value(raw_json, &["iacTool", "iac_tool"]).and_then(Value::as_str);
    unique_tools(target.into_iter().chain(iac))
}

fn block_metric_tools(raw_json: &Value) -> Vec<String> {
    if let Some(value) = info_value(raw_json, &["metricTools", "metric_tools"]) {
        return string_list(value);
    }
    unique_tools(
        [
            &["monitoring"][..],
            &["tracing"][..],
            &["logAggregation", "log_aggregation"][..],
        ]
        .into_iter()
        .filter_map(|keys| info_value(raw_json, keys).and_then(Value::as_str)),
    )
}

fn block_icon(raw_json: &Value) -> Option<String> {
    raw_json
        .get("icon")
        .and_then(Value::as_str)
        .filter(|icon| !icon.trim().is_empty())
        .map(str::to_owned)
}

fn block_connections(raw_json: &Value) -> impl Iterator<Item = BlockConnection> + '_ {
    raw_json
        .get("connections")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|connection| {
            let typed_target = connection.get("target").and_then(Value::as_str);
            let target = typed_target
                .or_else(|| connection.as_str())
                .or_else(|| connection.get("name").and_then(Value::as_str))
                .filter(|name| !name.trim().is_empty())?;
            let kind = typed_target
                .and_then(|_| connection.get("kind"))
                .and_then(|value| ConnectionType::deserialize(value).ok());
            let description = typed_target
                .and_then(|_| connection.get("description"))
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty())
                .map(str::to_owned);
            Some(BlockConnection {
                target: target.to_owned(),
                kind,
                description,
            })
        })
}

#[cfg(test)]
mod tests {
    use async_graphql::{EmptyMutation, EmptySubscription, Object, Schema};
    use serde_json::json;

    use super::{
        Block, ConnectionType, block_connections, block_deployments, block_icon, block_languages,
        block_metric_tools, block_owners,
    };

    struct InfoQuery;

    #[Object]
    impl InfoQuery {
        async fn block(&self) -> Block {
            Block {
                raw_json: json!({
                    "info": {
                        "languages": ["python", "rust"],
                        "deployments": ["ec2", "terraform"],
                        "metricTools": ["datadog", "jaeger"], "owners": "Platform and Data",
                        "docs": [{"site_name": "User guide", "http_url": "https://docs.example.com"}],
                        "website": [{"site_name": "Project", "http_url": "https://example.com"}]
                    },
                    "connections": [
                        {"target": "shared_identifier", "kind": "contains_diagram"},
                        {"target": "shared_identifier", "kind": "calls"},
                        {"target": "details_diagram", "kind": "contains_diagram"}
                    ],
                    "localServices": [
                        {"id": "example-api", "name": "API", "start": ["mise", "run", "api"],
                         "health": "http://127.0.0.1:8080/ready", "servicePort": 8000},
                        "example-web"
                    ]
                }),
            }
        }
    }

    #[tokio::test]
    async fn graphql_runtime_card_exposes_local_commands_and_ports() -> Result<(), serde_json::Error>
    {
        let schema = Schema::build(InfoQuery, EmptyMutation, EmptySubscription).finish();
        let response = schema
            .execute("{ block { cards { __typename ... on RuntimeCard { type serviceIds services { id name start health servicePort } } } } }")
            .await;
        assert_eq!(response.errors, Vec::new());
        assert_eq!(
            response.data.into_json()?,
            json!({"block": {"cards": [
                {"__typename": "InfoCard"},
                {"__typename": "RuntimeCard", "type": "RUNTIME",
                 "serviceIds": ["example-api", "example-web"],
                 "services": [{"id": "example-api", "name": "API", "start": ["mise", "run", "api"],
                               "health": "http://127.0.0.1:8080/ready", "servicePort": 8000}]}
            ]}})
        );
        Ok(())
    }

    #[tokio::test]
    async fn graphql_exposes_plural_lists_and_removes_obsolete_fields()
    -> Result<(), serde_json::Error> {
        let schema = Schema::build(InfoQuery, EmptyMutation, EmptySubscription).finish();
        let response = schema
            .execute("{ block { languages deployments metricTools owners docs { siteName httpUrl } website { siteName httpUrl } } }")
            .await;
        assert_eq!(response.errors, Vec::new());
        assert_eq!(
            response.data.into_json()?,
            json!({"block": {
                "languages": ["python", "rust"],
                "deployments": ["ec2", "terraform"],
                "metricTools": ["datadog", "jaeger"], "owners": "Platform and Data",
                "docs": [{"siteName": "User guide", "httpUrl": "https://docs.example.com"}],
                "website": [{"siteName": "Project", "httpUrl": "https://example.com"}]
            }})
        );
        for field in [
            "language",
            "links { siteName }",
            "deployment",
            "deploymentProvider",
            "authType",
            "ownerTeam",
            "monitoring",
            "tracing",
            "logAggregation",
            "iacTool",
        ] {
            let response = schema.execute(format!("{{ block {{ {field} }} }}")).await;
            assert!(
                !response.errors.is_empty(),
                "obsolete field {field} remains"
            );
        }
        Ok(())
    }

    #[test]
    fn ownership_migrates_legacy_strings_without_overriding_explicit_new_values() {
        for block in [
            json!({"info": {"ownerTeam": "Platform"}}),
            json!({"owner_team": "Platform"}),
            json!({"info": {"owners": "Platform"}}),
        ] {
            assert_eq!(block_owners(&block).as_deref(), Some("Platform"));
        }
        assert_eq!(
            block_owners(&json!({"info": {"owners": "", "ownerTeam": "Platform"}})).as_deref(),
            Some("")
        );
        assert_eq!(block_owners(&json!({})), None);
    }

    #[test]
    fn plural_info_fields_return_all_values_and_deduplicate_tools() {
        let block = json!({"info": {
            "languages": ["python", "rust"],
            "deployments": ["ec2", "terraform", "ec2"],
            "metricTools": ["datadog", "loki", "datadog", "sumo_logic"]
        }});
        assert_eq!(block_languages(&block), vec!["python", "rust"]);
        assert_eq!(block_deployments(&block), vec!["ec2", "terraform"]);
        assert_eq!(
            block_metric_tools(&block),
            vec!["datadog", "loki", "sumo_logic"]
        );
    }

    #[test]
    fn legacy_nested_info_fields_remain_readable_without_authentication() {
        let block = json!({"info": {
            "language": "javascript", "deployment": ["aws", "ec2"],
            "iacTool": "terraform", "monitoring": "datadog",
            "tracing": "datadog", "logAggregation": "sumologic", "authType": "jwt"
        }});
        assert_eq!(block_languages(&block), vec!["javascript"]);
        assert_eq!(block_deployments(&block), vec!["ec2", "terraform"]);
        assert_eq!(block_metric_tools(&block), vec!["datadog", "sumo_logic"]);
    }

    #[test]
    fn legacy_top_level_fields_and_snake_case_aliases_remain_readable() {
        let block = json!({
            "language": "python", "deployment": "helm", "iac_tool": "helm",
            "monitoring": "none", "tracing": "jaeger", "log_aggregation": "loki"
        });
        assert_eq!(block_languages(&block), vec!["python"]);
        assert_eq!(block_deployments(&block), vec!["helm"]);
        assert_eq!(block_metric_tools(&block), vec!["jaeger", "loki"]);
        assert_eq!(
            block_deployments(&json!({"deployment": ["azure", "batch"]})),
            vec!["batch_azure"]
        );
        assert_eq!(
            block_metric_tools(&json!({"info": {"metric_tools": ["grafana"]}})),
            vec!["grafana"]
        );
    }

    #[test]
    fn explicit_empty_lists_override_all_legacy_values() {
        let block = json!({
            "languages": ["ruby"], "deployments": ["heroku"], "metricTools": ["loki"],
            "info": {
                "languages": [], "language": "python",
                "deployments": [], "deployment": "ec2", "iacTool": "terraform",
                "metricTools": [], "monitoring": "datadog", "tracing": "jaeger"
            }
        });
        assert_eq!(block_languages(&block), Vec::<String>::new());
        assert_eq!(block_deployments(&block), Vec::<String>::new());
        assert_eq!(block_metric_tools(&block), Vec::<String>::new());
    }

    #[test]
    fn missing_and_malformed_info_lists_do_not_invent_defaults() {
        for block in [
            json!({}),
            json!({"info": {
                "languages": [null, 1, ""], "deployments": "ec2", "metricTools": ["none", {}]
            }}),
        ] {
            assert_eq!(block_languages(&block), Vec::<String>::new());
            assert_eq!(block_deployments(&block), Vec::<String>::new());
            assert_eq!(block_metric_tools(&block), Vec::<String>::new());
        }
    }

    #[test]
    fn block_icon_does_not_invent_classification_icon() {
        let block = json!({
            "icon": "",
            "classification": "database"
        });

        assert_eq!(block_icon(&block), None);
    }

    #[test]
    fn block_icon_prefers_explicit_icon() {
        let block = json!({
            "icon": "🧪",
            "classification": "database"
        });

        assert_eq!(block_icon(&block).as_deref(), Some("🧪"));
    }

    #[test]
    fn block_connections_support_manifest_references_and_legacy_names() {
        let block = json!({
            "connections": [
                { "name": "Database", "description": "Block description", "connections": [] },
                "Legacy Queue",
                { "target": "Events", "kind": "subscribes_to", "description": "**Order events**" },
                { "target": "Untyped" },
                { "target": "Old generic", "kind": "connects_to" }
            ]
        });

        let connections: Vec<_> = block_connections(&block).collect();
        assert_eq!(connections[0].target, "Database");
        assert!(connections[0].kind.is_none());
        assert!(connections[0].description.is_none());
        assert_eq!(connections[1].target, "Legacy Queue");
        assert_eq!(connections[2].target, "Events");
        assert_eq!(connections[2].kind, Some(ConnectionType::SubscribesTo));
        assert!(connections[3].kind.is_none());
        assert!(connections[4].kind.is_none());
        assert_eq!(
            connections[2].description.as_deref(),
            Some("**Order events**")
        );
    }

    #[tokio::test]
    async fn child_diagrams_are_excluded_from_block_edges() -> Result<(), serde_json::Error> {
        let schema = Schema::build(InfoQuery, EmptyMutation, EmptySubscription).finish();
        let response = schema
            .execute("{ block { connections connectionDetails { kind target } } }")
            .await;
        assert_eq!(response.errors, Vec::new());
        assert_eq!(
            response.data.into_json()?,
            json!({"block": {
                "connections": ["shared_identifier"],
                "connectionDetails": [
                    {"target": "shared_identifier", "kind": "CONTAINS_DIAGRAM"},
                    {"target": "shared_identifier", "kind": "CALLS"},
                    {"target": "details_diagram", "kind": "CONTAINS_DIAGRAM"}
                ]
            }})
        );
        Ok(())
    }

    #[test]
    fn block_connections_ignore_invalid_or_empty_references() {
        let block = json!({
            "connections": [{ "name": "" }, {}, null, 42]
        });

        assert!(block_connections(&block).next().is_none());
    }

    #[test]
    fn missing_icon_stays_absent() {
        assert_eq!(block_icon(&json!({"name": "API"})), None);
    }
}
