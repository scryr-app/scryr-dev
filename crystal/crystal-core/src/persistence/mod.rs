//! Persistence helpers for generated manifest artifacts.

use crate::manifest::{ManifestRequestContext, UpsertGeneratedManifestInput};
use serde_json::Value;
use std::path::Path;
use uuid::Uuid;

/// Revision-checked editing of a manifest and all its diagrams.
pub mod documents;
mod reports;
pub use reports::{
    read_delivery_snapshot, read_health_report, read_metrics_report, read_performance_report,
    read_raw_security_report, read_reports, read_secret_presence_report, read_security_report,
    read_settings_reports, read_verification_report, record_report,
};
mod action_history;
pub use action_history::{read_action_history, record_action_run};
mod collector_activity;
pub use collector_activity::{
    CollectorActivityPhase, active_collector_manifest_ids, ensure_collector_activity_table,
    record_collector_activity,
};

mod connection;
mod metadata;
mod persist;
mod sql;
mod sqlite_write;
mod turso_write;
mod write_rows;

mod manifest_envelope;
mod models;
mod read;
mod read_store;
mod samples;
mod schema;
pub use samples::seed_organization_samples;
mod write;

pub use connection::sqlite_path_from_env;
pub use models::{ArtifactKind, DatabaseBackend, DatabasePool, GeneratedManifestMap};

/// Persist a generated manifest artifact using the shared SQL layer.
///
/// # Errors
///
/// Rejects invalid value artifacts or storage failures.
pub async fn persist_generated_manifest(
    pool: &DatabasePool,
    input: &UpsertGeneratedManifestInput,
    request_context: &ManifestRequestContext,
) -> Result<Uuid, crate::Error> {
    if input.artifact_kind == ArtifactKind::Value {
        manifest_envelope::parse_manifest_envelope(&input.artifact_key, &input.content)
            .map_err(crate::Error::Validation)?;
    }
    persist::persist_generated_manifest(pool, input, request_context)
        .await
        .map_err(crate::Error::Storage)
}

/// Connect to storage from environment, defaulting to local `SQLite` when unset.
///
/// # Errors
///
/// Returns an error if the configured database cannot be opened.
pub async fn connect_from_env() -> Result<DatabasePool, crate::Error> {
    connection::connect_from_env()
        .await
        .map_err(crate::Error::Storage)
}

/// Connect to a `SQLite` database file, creating the file and its parent directory.
///
/// # Errors
///
/// Returns an error if the path cannot be prepared or `SQLite` cannot connect.
pub async fn connect_sqlite_path(path: &Path) -> Result<DatabasePool, crate::Error> {
    connection::connect_sqlite_path(path)
        .await
        .map_err(crate::Error::Storage)
}

/// List Scryr map value artifacts stored in storage.
///
/// # Errors
///
/// Returns an error if the storage table is unavailable or the rows cannot be queried.
pub async fn list_generated_manifest_maps(
    pool: &DatabasePool,
    clerk_org_id: &str,
) -> Result<Vec<GeneratedManifestMap>, crate::Error> {
    read::list_generated_manifest_maps(pool, clerk_org_id)
        .await
        .map_err(crate::Error::Storage)
}

/// Read a generated manifest JSON artifact from storage.
///
/// # Errors
///
/// Returns an error if the storage table is unavailable, the artifact is
/// missing, or the stored content is not valid JSON.
pub async fn read_generated_manifest_json(
    pool: &DatabasePool,
    clerk_org_id: &str,
    sample: Option<&str>,
) -> Result<Value, crate::Error> {
    read::read_generated_manifest_json(pool, clerk_org_id, sample)
        .await
        .map_err(crate::Error::Storage)
}

/// Read a generated manifest JSON artifact by exact Scryr identifier or row id.
///
/// # Errors
///
/// Returns an error if the storage table is unavailable, the artifact is
/// missing, or the stored content is not valid JSON.
pub async fn read_generated_manifest_json_by_scry_identifier(
    pool: &DatabasePool,
    clerk_org_id: &str,
    scry_identifier: &str,
) -> Result<Value, crate::Error> {
    read_generated_manifest_with_revision(pool, clerk_org_id, scry_identifier)
        .await
        .map(|(blocks, _)| blocks)
}

/// Read a generated manifest and its recorded Git revision in one storage query.
///
/// # Errors
/// Returns an error if the artifact is missing, invalid, or storage fails.
pub async fn read_generated_manifest_with_revision(
    pool: &DatabasePool,
    clerk_org_id: &str,
    scry_identifier: &str,
) -> Result<(Value, Option<String>), crate::Error> {
    read::read_generated_manifest_with_revision(pool, clerk_org_id, scry_identifier)
        .await
        .map_err(crate::Error::Storage)
}

/// Create the artifact storage table when it does not already exist.
///
/// # Errors
///
/// Returns an error if any schema bootstrap or migration step fails.
pub async fn ensure_table(pool: &DatabasePool) -> Result<(), crate::Error> {
    schema::ensure_table(pool)
        .await
        .map_err(crate::Error::Storage)
}

/// Remove legacy value-artifact keys after a successful modern value write.
///
/// # Errors
///
/// Returns an error if legacy artifact cleanup fails.
pub async fn cleanup_legacy_value_artifacts(
    pool: &DatabasePool,
    clerk_org_id: &str,
) -> Result<(), crate::Error> {
    write::cleanup_legacy_value_artifacts(pool, clerk_org_id)
        .await
        .map_err(crate::Error::Storage)
}

#[cfg(test)]
mod tests {
    use super::ArtifactKind;
    use super::connect_sqlite_path;
    use super::connection::sqlite_path_from_url;
    use super::ensure_table;
    use super::manifest_envelope::parse_manifest_blocks_value;
    use super::read::is_modern_manifest_artifact_key;
    use super::read_generated_manifest_json;
    use super::{DatabaseBackend, DatabasePool};
    use sqlx::Row;

    async fn test_sqlite_pool() -> Result<DatabasePool, String> {
        let path = std::env::temp_dir().join(format!("scryr-test-{}.db", uuid::Uuid::new_v4()));
        connect_sqlite_path(&path).await.map_err(String::from)
    }

    #[tokio::test]
    async fn invalid_card_upload_preserves_current_map_and_ledger()
    -> Result<(), Box<dyn std::error::Error>> {
        use crate::manifest::{ManifestRequestContext, UpsertGeneratedManifestInput};
        use serde_json::json;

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
        let mut envelope = json!({
            "files": [{"path":"index.scry","content":"api = Manifest(title='API')"}],
            "manifests": [{"name":"API","line_number":1}]
        });
        let original = envelope["manifests"].clone();
        let mut input = UpsertGeneratedManifestInput {
            artifact_kind: ArtifactKind::Value,
            artifact_key: "api".into(),
            folder_path: None,
            file_name: None,
            scry_identifier: Some("api".into()),
            name: Some("API".into()),
            git_commit_sha: None,
            content: envelope.to_string(),
        };
        super::persist_generated_manifest(&pool, &input, &context).await?;
        for (key, invalid) in [
            ("cardTypes", json!(["info", "info"])),
            (
                "secrets",
                json!([{"name":"TOKEN","environment":"prod","value":"test-value"}]),
            ),
            ("collectors", json!([{"name":"checks","provider":"health"}])),
        ] {
            envelope["manifests"] = original.clone();
            envelope["manifests"][0][key] = invalid;
            input.content = envelope.to_string();
            assert!(matches!(
                super::persist_generated_manifest(&pool, &input, &context).await,
                Err(crate::Error::Validation(_))
            ));
        }
        let blocks =
            super::read_generated_manifest_json_by_scry_identifier(&pool, "org", "api").await?;
        assert_eq!(blocks, original);
        let uploads: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM generated_manifest_uploads")
            .fetch_one(&sqlite)
            .await?;
        assert_eq!(uploads, 1);
        Ok(())
    }

    #[tokio::test]
    async fn deployment_variants_keep_separate_sources_and_blocks()
    -> Result<(), Box<dyn std::error::Error>> {
        use crate::generated_manifest_envelope::Environment;
        use crate::generation::map_artifacts_from_manifest_json;
        use crate::manifest::{ManifestRequestContext, UpsertGeneratedManifestInput};
        use serde_json::json;

        let pool = test_sqlite_pool().await?;
        let context = ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: "org".into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        };
        let envelope = |environment: Environment, source: &str| {
            json!({
                "files": [{"path": "index.scry", "content": source}],
                "manifests": [{
                    "name": "API",
                    "manifestId": format!("api:environment:{}", environment.name()),
                    "line_number": 1
                }],
                "diagrams": [{
                    "name": "Commerce",
                    "variable_name": "commerce",
                    "environment": environment,
                    "manifests": [{"name": "API"}]
                }]
            })
        };
        for (environment, source) in [
            (
                Environment::Staging,
                "api = Manifest(title='API') # staging",
            ),
            (
                Environment::Prod,
                "api = Manifest(title='API') # production",
            ),
        ] {
            let maps = map_artifacts_from_manifest_json(
                &envelope(environment, source).to_string(),
                "index",
            )?;
            for map in maps {
                super::persist_generated_manifest(
                    &pool,
                    &UpsertGeneratedManifestInput {
                        artifact_kind: ArtifactKind::Value,
                        artifact_key: map.artifact_key,
                        scry_identifier: Some(map.map_metadata.scry_identifier),
                        name: Some(map.map_metadata.name),
                        folder_path: Some(environment.scope_folder("")),
                        file_name: Some("index.scry".into()),
                        git_commit_sha: None,
                        content: map.manifest_json,
                    },
                    &context,
                )
                .await?;
            }
        }

        let staging = super::documents::read_document(&pool, "org", "commerce@staging").await?;
        let edited = envelope(
            Environment::Staging,
            "api = Manifest(title='API') # revised",
        );
        assert!(
            super::documents::prepare_save(&staging, &envelope(Environment::Prod, "wrong"))
                .is_err()
        );
        let inputs = super::documents::prepare_save(&staging, &edited)?;
        super::documents::save_document(&pool, &context, &staging, &inputs).await?;

        let production = super::documents::read_document(&pool, "org", "commerce@prod").await?;
        assert!(production.files[0].content.ends_with("# production"));
        let blocks =
            super::read_generated_manifest_json_by_scry_identifier(&pool, "org", "commerce@prod")
                .await?;
        assert_eq!(blocks[0]["manifestId"], "api:environment:prod");
        let blocks = super::read_generated_manifest_json_by_scry_identifier(
            &pool,
            "org",
            "commerce@staging",
        )
        .await?;
        assert_eq!(blocks[0]["manifestId"], "api:environment:staging");
        Ok(())
    }

    #[tokio::test]
    async fn catalog_marks_only_children_linked_by_current_maps_in_the_same_org()
    -> Result<(), Box<dyn std::error::Error>> {
        use serde_json::json;
        let pool = test_sqlite_pool().await?;
        ensure_table(&pool).await?;
        let DatabaseBackend::Sqlite(sqlite) = pool.backend() else {
            return Err("expected SQLite fixture".into());
        };
        let link = |target: &str| json!({"kind":"contains_diagram","target":target});
        for (org, kind, identifier, connections) in [
            (
                "org",
                "value",
                "parent",
                json!(["ordinary", {"name":"ordinary"}, link("parent"), link("child")]),
            ),
            ("org", "value", "child", json!([])),
            ("org", "value", "ordinary", json!([])),
            ("other", "value", "external", json!([link("ordinary")])),
            ("org", "superseded", "old", json!([link("ordinary")])),
        ] {
            sqlx::query("INSERT INTO generated_manifests (id, artifact_kind, scry_identifier, clerk_org_id, content) VALUES (?, ?, ?, ?, ?)")
                .bind(identifier).bind(kind).bind(identifier).bind(org)
                .bind(json!({"manifests":[{"connections":connections}]}).to_string())
                .execute(sqlite).await?;
        }
        let maps = super::list_generated_manifest_maps(&pool, "org").await?;
        assert_eq!(maps.len(), 3);
        for map in maps {
            assert_eq!(map.is_child_diagram, map.scry_identifier == "child");
        }
        Ok(())
    }

    #[test]
    fn modern_manifest_artifact_key_excludes_legacy_file_names() {
        assert!(is_modern_manifest_artifact_key("open_saas"));
        assert!(!is_modern_manifest_artifact_key(""));
        assert!(!is_modern_manifest_artifact_key("manifest.json"));
        assert!(!is_modern_manifest_artifact_key("plane/manifest.json"));
    }

    #[test]
    fn sqlite_url_path_resolution_matches_file_backed_sqlx_urls() {
        assert_eq!(
            sqlite_path_from_url("sqlite:data.db").as_deref(),
            Some(std::path::Path::new("data.db"))
        );
        assert_eq!(
            sqlite_path_from_url("sqlite://data.db?mode=rwc").as_deref(),
            Some(std::path::Path::new("data.db"))
        );
        assert_eq!(
            sqlite_path_from_url("sqlite:///tmp/scryr.db").as_deref(),
            Some(std::path::Path::new("/tmp/scryr.db"))
        );
        assert_eq!(
            sqlite_path_from_url("sqlite://space%20name.db").as_deref(),
            Some(std::path::Path::new("space name.db"))
        );
    }

    #[test]
    fn sqlite_url_path_resolution_skips_memory_databases() {
        assert_eq!(sqlite_path_from_url("sqlite::memory:"), None);
        assert_eq!(sqlite_path_from_url("sqlite://?mode=memory"), None);
        assert_eq!(
            sqlite_path_from_url("sqlite://data.db?mode=memory&cache=shared"),
            None
        );
    }

    #[tokio::test]
    async fn generated_manifest_value_artifacts_require_source_files_and_line_numbers()
    -> Result<(), String> {
        let pool = test_sqlite_pool().await?;

        let ensure_result = ensure_table(&pool).await;
        assert!(
            ensure_result.is_ok(),
            "generated_manifests table should be available: {ensure_result:?}"
        );

        let DatabaseBackend::Sqlite(sqlite_pool) = pool.backend() else {
            return Err("expected SQLite test pool".to_string());
        };
        sqlx::query(
            r"
            INSERT INTO generated_manifests (
                id, artifact_kind, manifeset_file_name, clerk_org_id, content
            )
            VALUES (?, ?, ?, ?, ?)
            ",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(ArtifactKind::Value.as_str())
        .bind("sample")
        .bind("org")
        .bind(
            r#"{
                "files": [{"path":"index.scry","content":"sample = Manifest(title='Sample')"}],
                "manifests": [{"name":"Sample","line_number":1}]
            }"#,
        )
        .execute(sqlite_pool)
        .await
        .map_err(|error| format!("failed to insert SQLite sample row: {error}"))?;

        let rows_result = sqlx::query(
            r"
            SELECT manifeset_file_name, content
            FROM generated_manifests
            WHERE artifact_kind = ?
            ORDER BY manifeset_file_name ASC
            ",
        )
        .bind(ArtifactKind::Value.as_str())
        .fetch_all(sqlite_pool)
        .await;

        let rows =
            rows_result.map_err(|error| format!("value artifacts should be queryable: {error}"))?;

        assert!(!rows.is_empty(), "expected at least one value artifact row");

        for row in rows {
            let artifact_key_result = row.try_get::<String, _>("manifeset_file_name");
            assert!(
                artifact_key_result.is_ok(),
                "row should include manifest file name: {artifact_key_result:?}"
            );
            let artifact_key = artifact_key_result.unwrap_or_default();

            let content_result = row.try_get::<String, _>("content");
            assert!(
                content_result.is_ok(),
                "row should include content: {content_result:?}"
            );
            let content = content_result.unwrap_or_default();

            let validation = parse_manifest_blocks_value(&artifact_key, &content);
            if let Err(error) = validation {
                assert!(
                    error.is_empty(),
                    "artifact {artifact_key} failed validation: {error}"
                );
            }
        }
        Ok(())
    }

    #[tokio::test]
    async fn sample_lookup_falls_back_to_unowned_legacy_rows() -> Result<(), String> {
        let pool = test_sqlite_pool().await?;

        ensure_table(&pool).await?;
        let test_run_id = uuid::Uuid::new_v4();
        let sample_key = format!("sample-fallback-{test_run_id}");
        let content = r#"{
            "files": [{"path":"index.scry","content":"sample = Manifest(title='Sample')"}],
            "manifests": [{"name":"Sample","line_number":1}]
        }"#;

        let DatabaseBackend::Sqlite(sqlite_pool) = pool.backend() else {
            return Err("expected SQLite test pool".to_string());
        };
        sqlx::query(
            r"
            INSERT INTO generated_manifests (
                id, artifact_kind, manifeset_file_name, clerk_org_id, content
            )
            VALUES (?, ?, ?, '', ?)
            ",
        )
        .bind(test_run_id.to_string())
        .bind(ArtifactKind::Value.as_str())
        .bind(&sample_key)
        .bind(content)
        .execute(sqlite_pool)
        .await
        .map_err(|error| format!("failed to insert unowned sample row: {error}"))?;

        let value =
            read_generated_manifest_json(&pool, "org_without_sample", Some(&sample_key)).await?;

        assert_eq!(
            value,
            serde_json::json!([{ "name": "Sample", "line_number": 1 }])
        );
        Ok(())
    }
}
