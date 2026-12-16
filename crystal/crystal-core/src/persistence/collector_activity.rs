//! Organization-scoped leases for active collectors.
#![allow(clippy::unused_async_trait_impl)] // async-graphql derives async enum resolvers.

use super::DatabasePool;
use crate::persistence::DatabaseBackend;
use crate::{manifest::ManifestRequestContext, reports::validate_manifest_id};
use async_graphql::Enum;
use uuid::Uuid;

pub(super) const CREATE_TABLE: &str = r"
CREATE TABLE IF NOT EXISTS collector_activity (
    clerk_org_id TEXT NOT NULL,
    manifest_id TEXT NOT NULL,
    clerk_user_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (clerk_org_id, manifest_id, clerk_user_id, run_id)
)";

const PRUNE: &str = "DELETE FROM collector_activity WHERE expires_at <= unixepoch()";
const START: &str = r"
INSERT INTO collector_activity (clerk_org_id, manifest_id, clerk_user_id, run_id, expires_at)
VALUES (?, ?, ?, ?, unixepoch() + 30)
ON CONFLICT DO UPDATE SET expires_at = excluded.expires_at";
const RENEW: &str = r"
UPDATE collector_activity
SET expires_at = unixepoch() + 30
WHERE clerk_org_id = ? AND manifest_id = ? AND clerk_user_id = ? AND run_id = ?
  AND expires_at > unixepoch()";
const FINISH: &str = r"
DELETE FROM collector_activity
WHERE clerk_org_id = ? AND manifest_id = ? AND clerk_user_id = ? AND run_id = ?";
const ACTIVE: &str = r"
SELECT DISTINCT manifest_id FROM collector_activity
WHERE clerk_org_id = ? AND expires_at > unixepoch()
ORDER BY manifest_id";

/// Event in a collector run's lifecycle.
#[derive(Clone, Copy, Debug, Enum, Eq, PartialEq)]
pub enum CollectorActivityPhase {
    /// Open the lease before calling the collector.
    Started,
    /// Extend a lease while its collector keeps running.
    Heartbeat,
    /// Close the lease after success or failure.
    Finished,
}

/// Prepare the activity table before serving its first request.
///
/// # Errors
/// Returns an error if the storage backend cannot create the table.
pub async fn ensure_collector_activity_table(pool: &DatabasePool) -> Result<(), String> {
    super::schema::ensure_table(pool).await
}

/// Update a collector's 30-second lease using the shared database clock.
///
/// # Errors
/// Rejects invalid identities, unauthorized writes, and database failures.
pub async fn record_collector_activity(
    pool: &DatabasePool,
    context: &ManifestRequestContext,
    manifest_id: &str,
    run_id: Uuid,
    phase: CollectorActivityPhase,
) -> Result<bool, String> {
    if context.clerk_org_id.is_empty() || !context.can_write_generated_manifests() {
        return Err("active organization role cannot report collector activity".into());
    }
    validate_manifest_id(manifest_id)?;
    let statement = match phase {
        CollectorActivityPhase::Started => {
            execute(pool, PRUNE, []).await?;
            START
        }
        CollectorActivityPhase::Heartbeat => RENEW,
        CollectorActivityPhase::Finished => FINISH,
    };
    let count = execute(
        pool,
        statement,
        [
            &context.clerk_org_id,
            manifest_id,
            &context.clerk_user_id,
            &run_id.to_string(),
        ],
    )
    .await?;
    Ok(count > 0)
}

/// List distinct manifest IDs with an unexpired run in the active organization.
///
/// # Errors
/// Rejects missing organization scope and database failures.
pub async fn active_collector_manifest_ids(
    pool: &DatabasePool,
    organization: &str,
) -> Result<Vec<String>, String> {
    if organization.is_empty() {
        return Err("active organization required".into());
    }
    match pool.backend() {
        DatabaseBackend::Sqlite(pool) => sqlx::query_scalar(ACTIVE)
            .bind(organization)
            .fetch_all(pool)
            .await
            .map_err(|error| error.to_string()),
        DatabaseBackend::Turso(database) => {
            let connection = database.connect().map_err(|error| error.to_string())?;
            let mut rows = connection
                .query(ACTIVE, [organization])
                .await
                .map_err(|error| error.to_string())?;
            let mut manifests = Vec::new();
            while let Some(row) = rows.next().await.map_err(|error| error.to_string())? {
                manifests.push(row.get(0).map_err(|error| error.to_string())?);
            }
            Ok(manifests)
        }
    }
}

/// Apply the same lease transition on either supported storage backend.
async fn execute<const N: usize>(
    pool: &DatabasePool,
    statement: &'static str,
    params: [&str; N],
) -> Result<u64, String> {
    match pool.backend() {
        DatabaseBackend::Sqlite(pool) => {
            let mut query = sqlx::query(statement);
            for param in params {
                query = query.bind(param);
            }
            query
                .execute(pool)
                .await
                .map(|result| result.rows_affected())
                .map_err(|error| error.to_string())
        }
        DatabaseBackend::Turso(database) => database
            .connect()
            .map_err(|error| error.to_string())?
            .execute(statement, params)
            .await
            .map_err(|error| error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        CollectorActivityPhase, DatabaseBackend, ManifestRequestContext, Uuid,
        active_collector_manifest_ids, ensure_collector_activity_table, record_collector_activity,
    };

    #[tokio::test]
    async fn separate_pools_share_leases_and_late_heartbeats_cannot_recreate_them()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("collector-activity.db");
        let writer = crate::persistence::connect_sqlite_path(&path).await?;
        let reader = crate::persistence::connect_sqlite_path(&path).await?;
        ensure_collector_activity_table(&writer).await?;
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "org".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let id = Uuid::new_v4();
        let manifest_id = "service/api";
        assert!(
            record_collector_activity(
                &writer,
                &context,
                manifest_id,
                id,
                CollectorActivityPhase::Started
            )
            .await?
        );
        assert_eq!(
            active_collector_manifest_ids(&reader, "org").await?,
            [manifest_id]
        );
        let DatabaseBackend::Sqlite(sqlite) = writer.backend() else {
            return Err("expected a local SQLite pool".into());
        };
        sqlx::query("UPDATE collector_activity SET expires_at = unixepoch()")
            .execute(sqlite)
            .await?;
        assert_eq!(
            active_collector_manifest_ids(&reader, "org").await?,
            Vec::<String>::new()
        );
        assert!(
            !record_collector_activity(
                &writer,
                &context,
                manifest_id,
                id,
                CollectorActivityPhase::Heartbeat
            )
            .await?
        );
        Ok(())
    }
}
