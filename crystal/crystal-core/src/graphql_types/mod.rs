//! GraphQL object and enum types shared by the server and CLI.

mod block;
mod cards;
mod health;
mod json_access;
mod map;
mod performance;
mod security;
mod verification;

pub use block::{Block, Link};
pub(crate) use cards::validate_card_declarations;
pub use cards::{
    Card, CardType, HealthChecksObservation, MetricsObservation, MetricsResult, SecretRequirement,
    SecretRequirementStatus, SettingEvidence, SettingSource, SettingVariable, secret_requirements,
};
pub use health::HealthStatus;
pub use map::ScryrMap;
pub use performance::{PerformanceMetrics, PerformanceObservation, PerformanceResult};
pub use security::{SecurityFinding, SecurityObservation, SecurityResult, SecuritySeverity};
pub use verification::{VerificationCase, VerificationObservation, VerificationResult};

// Canonical upload types also live in the shared manifest model module.
pub use crate::manifest::{
    ArtifactKind, UpsertGeneratedManifestInput, UpsertGeneratedManifestPayload,
};
