//! GraphQL object and enum types shared by the server and CLI.

mod block;
mod health;
mod json_access;
mod map;
mod verification;

pub use block::{Block, Link};
pub use health::HealthStatus;
pub use map::ScryrMap;
pub use verification::{VerificationObservation, VerificationResult};

// Canonical upload types also live in the shared manifest model module.
pub use crate::manifest::{
    ArtifactKind, UpsertGeneratedManifestInput, UpsertGeneratedManifestPayload,
};
