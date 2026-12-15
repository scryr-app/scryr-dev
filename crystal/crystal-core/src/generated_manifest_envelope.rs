//! Shared generated manifest envelope models.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Deployment selected when a manifest was executed.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Environment {
    /// Local workstation.
    Local,
    /// Development.
    Dev,
    /// Staging.
    Staging,
    /// Quality assurance.
    Qa,
    /// Production.
    Prod,
}

impl Environment {
    /// Read the deployment from its lowercase name.
    #[must_use]
    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "local" => Some(Self::Local),
            "dev" => Some(Self::Dev),
            "staging" => Some(Self::Staging),
            "qa" => Some(Self::Qa),
            "prod" => Some(Self::Prod),
            _ => None,
        }
    }

    /// Read the deployment suffix of a published diagram identifier.
    #[must_use]
    pub fn from_diagram_identifier(identifier: &str) -> Option<Self> {
        identifier
            .rsplit_once('@')
            .and_then(|(_, name)| Self::from_name(name))
    }

    /// Return the lowercase SDK and wire name.
    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Dev => "dev",
            Self::Staging => "staging",
            Self::Qa => "qa",
            Self::Prod => "prod",
        }
    }

    /// Give each deployment its own source document at the same relative location.
    #[must_use]
    pub fn scope_folder(self, folder: &str) -> String {
        if folder.is_empty() {
            format!("@{}", self.name())
        } else {
            format!("{folder}/@{}", self.name())
        }
    }
}

/// A single manifest source file stored alongside generated manifests.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ManifestSourceFile {
    /// Relative path within the captured manifest source root.
    pub path: String,
    /// Source file contents.
    pub content: String,
}

/// Persisted value-artifact envelope for generated manifests and their metadata.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct GeneratedManifestEnvelope {
    /// Source files required to reconstruct the generated manifests.
    #[serde(default)]
    pub files: Vec<ManifestSourceFile>,
    /// Top-level manifest records emitted by the adapter.
    pub manifests: Option<Vec<GeneratedManifestRecord>>,
    /// Forge records preserved in scoped map artifacts.
    #[serde(default)]
    pub forges: Vec<Value>,
    /// Diagram records that define map-specific artifacts.
    pub diagrams: Option<Vec<GeneratedDiagramRecord>>,
    /// Future envelope fields preserved at the serialization edge.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl GeneratedManifestEnvelope {
    /// Build an envelope from raw adapter values.
    ///
    /// # Errors
    ///
    /// Returns an error if a manifest or diagram value does not have the
    /// expected object shape.
    pub fn from_adapter_values(
        files: Vec<ManifestSourceFile>,
        manifests: Vec<Value>,
        forges: Vec<Value>,
        diagrams: Vec<Value>,
    ) -> Result<Self, String> {
        Ok(Self {
            files,
            manifests: Some(
                manifests
                    .into_iter()
                    .map(GeneratedManifestRecord::from_value)
                    .collect::<Result<Vec<_>, _>>()?,
            ),
            forges,
            diagrams: Some(
                diagrams
                    .into_iter()
                    .map(GeneratedDiagramRecord::from_value)
                    .collect::<Result<Vec<_>, _>>()?,
            ),
            extra: Map::new(),
        })
    }

    /// Return manifest records or a validation error.
    ///
    /// # Errors
    ///
    /// Returns an error if the envelope has no manifest array.
    pub fn require_manifests(&self) -> Result<&[GeneratedManifestRecord], String> {
        let manifests = self.manifests.as_deref().ok_or_else(|| {
            "Generated manifest JSON did not include a manifest array".to_string()
        })?;
        for manifest in manifests {
            crate::graphql_types::validate_card_declarations(&manifest.extra)?;
        }
        Ok(manifests)
    }

    /// Consume the envelope and return its manifest records as raw JSON values.
    #[must_use]
    pub fn into_manifest_values(self) -> Vec<Value> {
        self.manifests
            .unwrap_or_default()
            .into_iter()
            .map(GeneratedManifestRecord::into_value)
            .collect()
    }
}

/// Top-level Manifest record emitted by Python.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct GeneratedManifestRecord {
    /// Manifest display name used by Diagram references.
    pub name: Option<String>,
    /// Remaining manifest payload fields.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl GeneratedManifestRecord {
    /// Convert a raw JSON manifest object into a typed record.
    ///
    /// # Errors
    ///
    /// Returns an error if the value is not a JSON object.
    pub fn from_value(value: Value) -> Result<Self, String> {
        serde_json::from_value(value)
            .map_err(|error| format!("Generated Manifest record was malformed: {error}"))
    }

    /// Return the source line number attached to this manifest record.
    #[must_use]
    pub fn line_number(&self) -> Option<i64> {
        self.extra.get("line_number").and_then(Value::as_i64)
    }

    /// Convert this record back into a JSON value.
    #[must_use]
    pub fn into_value(self) -> Value {
        serde_json::to_value(self).unwrap_or(Value::Null)
    }
}

/// Top-level Diagram record emitted by Python.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct GeneratedDiagramRecord {
    /// Diagram display name.
    pub name: Option<String>,
    /// Python variable name used as stable map id.
    pub variable_name: Option<String>,
    /// Identifies the separately published deployment, when selected.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub environment: Option<Environment>,
    /// Manifest references contained in this Diagram.
    pub manifests: Option<Vec<DiagramManifestReference>>,
    /// Remaining diagram payload fields.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl GeneratedDiagramRecord {
    /// Convert a raw JSON diagram object into a typed record.
    ///
    /// # Errors
    ///
    /// Returns an error if the value is not a JSON object.
    pub fn from_value(value: Value) -> Result<Self, String> {
        serde_json::from_value(value)
            .map_err(|error| format!("Generated Diagram record was malformed: {error}"))
    }
}

/// Manifest reference embedded in a Diagram record.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct DiagramManifestReference {
    /// Referenced Manifest display name.
    pub name: Option<String>,
    /// Remaining reference payload fields.
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}
