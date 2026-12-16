//! Public and row models for generated manifest persistence.

use sqlx::SqlitePool;
use std::sync::Arc;

pub use crate::graphql_types::ScryrMap as GeneratedManifestMap;
pub use crate::manifest::ArtifactKind;

/// Database row shape used when listing generated maps.
pub(super) type GeneratedManifestMapRow = (
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    String,
    String,
    Option<String>,
    String,
    bool,
    Option<String>,
);

/// SQL database pool used for generated manifest persistence.
#[derive(Clone)]
pub struct DatabasePool {
    backend: DatabaseBackend,
    pub(super) schema_ready: Arc<tokio::sync::OnceCell<()>>,
}

/// Storage driver used by a pool.
#[derive(Clone)]
pub enum DatabaseBackend {
    /// Hosted Turso/libSQL storage.
    Turso(Arc<libsql::Database>),
    /// Zero-setup local `SQLite` storage.
    Sqlite(SqlitePool),
}

impl DatabasePool {
    /// Wrap a local SQLite pool with shared schema initialization.
    #[must_use]
    pub fn sqlite(pool: SqlitePool) -> Self {
        Self {
            backend: DatabaseBackend::Sqlite(pool),
            schema_ready: Arc::default(),
        }
    }

    /// Wrap a hosted Turso database with shared schema initialization.
    #[must_use]
    pub fn turso(database: Arc<libsql::Database>) -> Self {
        Self {
            backend: DatabaseBackend::Turso(database),
            schema_ready: Arc::default(),
        }
    }

    /// Access the underlying storage driver.
    #[must_use]
    pub const fn backend(&self) -> &DatabaseBackend {
        &self.backend
    }

    /// Return a short human-readable backend name.
    #[must_use]
    pub const fn backend_name(&self) -> &'static str {
        match self.backend() {
            DatabaseBackend::Turso(_) => "turso",
            DatabaseBackend::Sqlite(_) => "sqlite",
        }
    }
}
