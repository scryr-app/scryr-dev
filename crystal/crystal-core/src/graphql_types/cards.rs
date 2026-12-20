//! Per-block card declarations and normalized evidence returned by GraphQL.
#![allow(clippy::unused_async_trait_impl)] // async-graphql enum derives require async.

use super::{PerformanceResult, SecurityResult, VerificationResult};
use crate::reports::{HealthCheck, SecretStatus, is_secret_environment, is_secret_name};
use async_graphql::{Enum, SimpleObject, Union};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::collections::HashSet;

/// Presentation and evidence category selected by a manifest.
#[derive(Clone, Copy, Debug, Deserialize, Enum, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CardType {
    /// Static description, technology, and links.
    Info,
    /// Lint, type-check, test, and performance evidence.
    Health,
    /// Dependency or image vulnerabilities.
    Vulnerabilities,
    /// Availability of required secret names.
    Secrets,
    /// Build outputs and provenance.
    Artifacts,
    /// Reported deployments and observed runtime identity.
    Deployments,
    /// Live service status and controls on the local machine.
    Runtime,
    /// Performance metrics and load-test observations.
    Metrics,
}

/// One typed card exposed by a block.
#[derive(Union)]
pub enum Card {
    /// Static block metadata.
    Info(InfoCard),
    /// Checks for the block.
    Health(HealthCard),
    /// Vulnerability evidence.
    Vulnerabilities(VulnerabilitiesCard),
    /// Secret availability.
    Secrets(SecretsCard),
    /// Build outputs from the block's shared delivery evidence.
    Artifacts(ArtifactsCard),
    /// Deployments from the block's shared delivery evidence.
    Deployments(DeploymentsCard),
    /// Local service references.
    Runtime(RuntimeCard),
    /// Live and synthetic performance metrics.
    Metrics(MetricsCard),
}

/// Static card backed by the block's Info fields.
#[derive(SimpleObject)]
pub struct InfoCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
}

/// Verification, CI checks, and load tests.
#[derive(SimpleObject)]
pub struct HealthCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
    /// Unit or integration test evidence.
    pub verification: Option<VerificationResult>,
    /// Load-test evidence.
    pub performance: Option<PerformanceResult>,
    /// Latest evidence for each configured check collector.
    pub checks: Vec<HealthChecksObservation>,
    /// Configured check collectors without evidence for the diagram commit.
    pub missing_collectors: Vec<String>,
}

/// Live and synthetic performance evidence.
#[derive(SimpleObject)]
pub struct MetricsCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
    /// Latest window for each declared live collector.
    pub reports: Vec<MetricsResult>,
    /// Load-test evidence for the selected diagram revision.
    pub performance: Option<PerformanceResult>,
}

/// A configured live collector and the most recent matching collection.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct MetricsResult {
    /// Collector name.
    pub name: String,
    /// Target environment.
    pub environment: String,
    /// Configured lookback in seconds.
    pub window_seconds: u32,
    /// Configured interval between query evaluations.
    pub step_seconds: u32,
    /// Most recent matching collection, if ever collected.
    pub observation: Option<MetricsObservation>,
}

/// Normalized evidence for a single collection.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct MetricsObservation {
    /// Capture time.
    pub observed_at: String,
    /// Stable identity for the collected window.
    pub run_id: String,
    /// Inclusive start of the window in epoch seconds.
    pub window_start: f64,
    /// Inclusive end of the window in epoch seconds.
    pub window_end: f64,
    /// Collected results in configuration order.
    pub series: Vec<crate::metrics::MetricSeries>,
}

/// CI observation for one named collector.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct HealthChecksObservation {
    /// Name of the collector.
    pub name: String,
    /// Code revision checked.
    pub commit_sha: String,
    /// Source observation timestamp.
    pub observed_at: String,
    /// Outcomes from the check runner.
    pub checks: Vec<HealthCheck>,
}

/// Dependency or image scanning card.
#[derive(SimpleObject)]
pub struct VulnerabilitiesCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
    /// First declared scan, retained for existing queries.
    pub security: Option<SecurityResult>,
    /// Each declared source and its latest evidence.
    pub reports: Vec<SecurityResult>,
}

/// Setting card with grouped public values and names-only secrets.
#[derive(SimpleObject)]
pub struct SecretsCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
    /// Declared secret names and their availability.
    pub requirements: Vec<SecretRequirementStatus>,
    /// Configuration evidence grouped by the server.
    pub settings: SettingEvidence,
}

/// Evidence for a block's public variables and secret names.
#[derive(Default, Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SettingEvidence {
    /// Public variables grouped by name and target environment.
    pub variables: Vec<SettingVariable>,
    /// Unique secret names within the block.
    pub secret_names: Vec<String>,
    /// Declared layers for which no reports have been collected.
    pub uncollected_layers: Vec<String>,
}

/// One logical variable in a single environment.
#[derive(Deserialize, Serialize, SimpleObject)]
pub struct SettingVariable {
    /// Canonical, case-sensitive name of the environment variable.
    pub name: String,
    /// Target environment.
    pub environment: String,
    /// Values reported by the layers defining the variable.
    pub sources: Vec<SettingSource>,
}

/// A public value observed in one configuration layer.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SettingSource {
    /// Name of the collector for the layer.
    pub layer: String,
    /// Variable name used at the source.
    pub source_name: String,
    /// Public value observed at that layer.
    pub value: String,
    /// Time the source report was produced.
    pub observed_at: String,
}

/// A secret declaration with availability from the corresponding runner.
#[derive(Deserialize, Serialize, SimpleObject)]
#[serde(rename_all = "camelCase")]
pub struct SecretRequirementStatus {
    /// Environment variable name.
    pub name: String,
    /// Environment that requires the secret.
    pub environment: String,
    /// Observed availability or unknown.
    pub status: SecretStatus,
    /// Time of the observation, when present.
    pub observed_at: Option<String>,
}

/// Artifact card backed by the block's delivery configuration and snapshot.
#[derive(SimpleObject)]
pub struct ArtifactsCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
}

/// Deployment card backed by the block's delivery snapshot and assessments.
#[derive(SimpleObject)]
pub struct DeploymentsCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
}

/// Services referenced by this block's local runtime card.
#[derive(SimpleObject)]
pub struct RuntimeCard {
    /// Category shared by the map's selectors.
    pub r#type: CardType,
    /// Service IDs in declaration order, including legacy references.
    pub service_ids: Vec<String>,
    /// Service commands and ports declared in the manifest.
    pub services: Vec<LocalService>,
}

/// One service's local startup command and readiness endpoint.
#[derive(Deserialize, SimpleObject)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalService {
    /// Stable identifier used by the local runner.
    pub id: String,
    /// Name displayed on the Runtime card.
    pub name: String,
    /// Foreground startup command and arguments.
    pub start: Vec<String>,
    /// Local HTTP readiness URL, including the host port.
    pub health: String,
    /// Internal service port when it differs from the host port.
    pub service_port: Option<u16>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum LocalServiceRef {
    Legacy(String),
    Declared(LocalService),
}

impl LocalServiceRef {
    fn id(&self) -> &str {
        match self {
            Self::Legacy(id) => id,
            Self::Declared(service) => &service.id,
        }
    }
}

impl RuntimeCard {
    pub(super) fn from_manifest(value: Option<&Value>) -> Result<Self, String> {
        let definitions = local_service_definitions(value)?;
        let service_ids = definitions
            .iter()
            .map(|service| service.id().to_owned())
            .collect();
        let services = definitions
            .into_iter()
            .filter_map(|service| match service {
                LocalServiceRef::Legacy(_) => None,
                LocalServiceRef::Declared(definition) => Some(definition),
            })
            .collect();
        Ok(Self {
            r#type: CardType::Runtime,
            service_ids,
            services,
        })
    }
}

fn local_service_definitions(value: Option<&Value>) -> Result<Vec<LocalServiceRef>, String> {
    let services = value
        .map(parse::<Vec<LocalServiceRef>>)
        .transpose()?
        .unwrap_or_default();
    let mut seen = HashSet::new();
    if services.len() > 32
        || services.iter().any(|service| {
            let id = service.id();
            let mut bytes = id.bytes();
            let alphanumeric = |byte: u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
            id.len() > 128
                || !bytes.next().is_some_and(alphanumeric)
                || !bytes.all(|byte| alphanumeric(byte) || b"._-".contains(&byte))
                || !seen.insert(id)
                || matches!(service, LocalServiceRef::Declared(definition) if
                    definition.name.trim().is_empty()
                    || definition.start.first().is_none_or(|arg| arg.trim().is_empty())
                    || definition.start.iter().any(|arg| arg.contains('\0'))
                    || definition.health.trim().is_empty()
                    || definition.service_port == Some(0))
        })
    {
        return Err("invalid or duplicate local service declaration".into());
    }
    Ok(services)
}

/// A manifest's declaration contains only an environment variable name and scope.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SecretRequirement {
    /// Environment variable name.
    pub name: String,
    /// Runner environment that requires the secret.
    pub environment: String,
}

/// Decode and validate explicit card choices while preserving omitted vs empty.
///
/// # Errors
/// Rejects malformed choices and repeated categories.
pub(crate) fn explicit_cards(value: Option<&Value>) -> Result<Option<Vec<CardType>>, String> {
    let cards = value.map(parse::<Vec<CardType>>).transpose()?;
    if let Some(cards) = &cards {
        let mut types = HashSet::new();
        if cards.iter().any(|kind| !types.insert(kind)) {
            return Err("cardTypes must be unique".into());
        }
    }
    Ok(cards)
}

/// Read the name and environment pairs permitted in a secret declaration.
///
/// # Errors
/// Rejects undeclared fields, invalid identifiers, and duplicate pairs.
pub fn secret_requirements(value: Option<&Value>) -> Result<Vec<SecretRequirement>, String> {
    let requirements = value
        .map(parse::<Vec<SecretRequirement>>)
        .transpose()
        .map_err(|_| "secrets must contain only name and environment".to_owned())?
        .unwrap_or_default();
    let mut keys = HashSet::new();
    if requirements.iter().any(|requirement| {
        !is_secret_name(&requirement.name)
            || !is_secret_environment(&requirement.environment)
            || !keys.insert((&requirement.name, &requirement.environment))
    }) {
        return Err("invalid or duplicate secret name and environment".into());
    }
    Ok(requirements)
}

/// Validate source-owned fields before serving or persisting the generated envelope.
pub(crate) fn validate_card_declarations(
    fields: &serde_json::Map<String, Value>,
) -> Result<(), String> {
    let cards = explicit_cards(fields.get("cardTypes"))?;
    let services = local_service_definitions(fields.get("localServices"))?;
    if services.is_empty() && cards.is_some_and(|kinds| kinds.contains(&CardType::Runtime)) {
        return Err("Runtime card requires localServices".into());
    }
    let has_metrics = has_metrics_collector(fields.get("collectors"));
    let requirements = secret_requirements(fields.get("secrets"))?;
    if !requirements.is_empty()
        || has_health_collector(fields.get("collectors"))
        || has_settings_collector(fields.get("collectors"))
        || has_metrics
    {
        crate::reports::validate_manifest_id(
            fields
                .get("manifestId")
                .and_then(Value::as_str)
                .unwrap_or_default(),
        )?;
    }
    Ok(())
}

/// Deserialize a typed field without exposing values from malformed declarations.
fn parse<T: DeserializeOwned>(value: &Value) -> Result<T, String> {
    T::deserialize(value).map_err(|_| "invalid card declaration".into())
}

fn has_health_collector(collectors: Option<&Value>) -> bool {
    collectors.and_then(Value::as_array).is_some_and(|entries| {
        entries.iter().any(|entry| {
            entry["provider"] == "health"
                || (entry["provider"] == "junit"
                    && (entry["reportPath"].is_string() || entry["job"].is_string()))
        })
    })
}

fn has_settings_collector(collectors: Option<&Value>) -> bool {
    collectors
        .and_then(Value::as_array)
        .is_some_and(|entries| entries.iter().any(|entry| entry["provider"] == "settings"))
}

fn has_metrics_collector(collectors: Option<&Value>) -> bool {
    collectors
        .and_then(Value::as_array)
        .is_some_and(|entries| entries.iter().any(|entry| entry["provider"] == "metrics"))
}

/// Return the card types for a block, including cards inferred for older manifests.
pub(super) fn resolved_cards(value: &Value) -> Result<Vec<CardType>, String> {
    if let Some(cards) = explicit_cards(value.get("cardTypes"))? {
        return Ok(cards);
    }

    let has_section = |key: &str| value.get(key).is_some_and(|section| !section.is_null());
    let has_delivery = has_section("delivery");
    let has_metrics = has_metrics_collector(value.get("collectors"));
    Ok([
        (true, CardType::Info),
        (
            has_section("verification")
                || (has_section("performance") && !has_metrics)
                || has_health_collector(value.get("collectors")),
            CardType::Health,
        ),
        (
            has_section("security")
                || value["collectors"].as_array().is_some_and(|collectors| {
                    collectors.iter().any(|collector| {
                        crate::reports::security_collector_source(collector).is_some()
                    })
                }),
            CardType::Vulnerabilities,
        ),
        (
            value["secrets"]
                .as_array()
                .is_some_and(|items| !items.is_empty())
                || has_settings_collector(value.get("collectors")),
            CardType::Secrets,
        ),
        (has_delivery, CardType::Artifacts),
        (has_delivery, CardType::Deployments),
        (
            value["localServices"]
                .as_array()
                .is_some_and(|ids| !ids.is_empty()),
            CardType::Runtime,
        ),
        (has_metrics, CardType::Metrics),
    ]
    .into_iter()
    .filter_map(|(enabled, kind)| enabled.then_some(kind))
    .collect())
}

#[cfg(test)]
mod tests {
    use super::{CardType, resolved_cards, validate_card_declarations};
    use serde_json::json;

    #[test]
    fn explicit_card_selection_overrides_legacy_inference() -> Result<(), String> {
        let legacy = json!({"delivery":{}, "performance":{}, "security":{}});
        assert_eq!(
            resolved_cards(&legacy)?,
            vec![
                CardType::Info,
                CardType::Health,
                CardType::Vulnerabilities,
                CardType::Artifacts,
                CardType::Deployments
            ]
        );
        assert_eq!(resolved_cards(&json!({"delivery":{}, "cardTypes":[]}))?, []);
        assert_eq!(
            resolved_cards(&json!({"delivery":{}, "cardTypes":["secrets", "info"]}))?,
            vec![CardType::Secrets, CardType::Info]
        );
        assert!(resolved_cards(&json!({"cardTypes":["info", "info"]})).is_err());
        assert!(resolved_cards(&json!({"cardTypes":["other"]})).is_err());
        Ok(())
    }

    #[test]
    fn secret_declarations_reject_values_without_echoing_input() {
        let fields = serde_json::Map::from_iter([(
            "secrets".to_owned(),
            json!([{"name":"TOKEN", "environment":"prod", "value":"test-value"}]),
        )]);
        assert_eq!(
            validate_card_declarations(&fields),
            Err("secrets must contain only name and environment".into())
        );
    }

    #[test]
    fn runtime_requires_valid_service_ids() -> Result<(), String> {
        let fields = json!({"localServices": ["my-api", "my-web"]});
        assert_eq!(
            resolved_cards(&fields)?,
            [CardType::Info, CardType::Runtime]
        );
        for invalid in [
            json!({"cardTypes": ["runtime"]}),
            json!({"localServices": ["my-api", "my-api"]}),
            json!({"localServices": ["http://localhost"]}),
        ] {
            if let Some(fields) = invalid.as_object() {
                assert!(validate_card_declarations(fields).is_err());
            }
        }
        Ok(())
    }
}
