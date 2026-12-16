//! Organization-scoped operational report storage.
use super::{DatabasePool, schema};
use crate::persistence::DatabaseBackend;
use crate::{manifest::ManifestRequestContext, reports::Report};
use sha2::{Digest, Sha256};
use std::fmt::Write as _;

pub(super) const CREATE_TABLE: &str = "CREATE TABLE IF NOT EXISTS manifest_reports (clerk_org_id TEXT NOT NULL, manifest_id TEXT NOT NULL, fingerprint TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, observed_at TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, content TEXT NOT NULL, PRIMARY KEY(clerk_org_id, manifest_id, fingerprint))";

/// Store a validated report, returning false for an identical retry.
/// # Errors
/// Rejects invalid reports, unauthorized principals and storage failures.
pub async fn record_report(
    pool: &DatabasePool,
    context: &ManifestRequestContext,
    id: &str,
    report: Report,
) -> Result<bool, String> {
    crate::reports::validate_manifest_id(id)?;
    if context.clerk_org_id.is_empty() || !context.can_write_generated_manifests() {
        return Err("active organization role cannot report".into());
    }
    report.validate()?;
    if let crate::reports::ReportData::Delivery { snapshot } = &report.data {
        snapshot.validate_for_manifest(id)?;
    }
    let serialized = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    let raw_size = match &report.data {
        crate::reports::ReportData::Security {
            raw_report: Some(raw),
            ..
        } => serde_json::to_string(raw).map_err(|e| e.to_string())?.len(),
        _ => 0,
    };
    if serialized.len().saturating_sub(raw_size) > 2_000_000 {
        return Err("report exceeds 2 MB".into());
    }
    let fingerprint = Sha256::digest(serialized.as_bytes()).iter().fold(
        String::with_capacity(64),
        |mut output, byte| {
            let _ = write!(output, "{byte:02x}");
            output
        },
    );
    let params = vec![
        context.clerk_org_id.clone(),
        id.into(),
        fingerprint,
        report.kind().into(),
        report.scope.clone(),
        report
            .observed_at
            .to_rfc3339_opts(chrono::SecondsFormat::Nanos, true),
        serialized,
    ];
    schema::ensure_table(pool).await?;
    let sql = "INSERT INTO manifest_reports (clerk_org_id,manifest_id,fingerprint,kind,scope,observed_at,content) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING";
    let count = match pool.backend() {
        DatabaseBackend::Sqlite(p) => {
            let mut q = sqlx::query(sql);
            for v in &params {
                q = q.bind(v);
            }
            q.execute(p)
                .await
                .map_err(|e| e.to_string())?
                .rows_affected()
        }
        DatabaseBackend::Turso(db) => db
            .connect()
            .map_err(|e| e.to_string())?
            .execute(
                sql,
                params
                    .into_iter()
                    .map(libsql::Value::Text)
                    .collect::<Vec<_>>(),
            )
            .await
            .map_err(|e| e.to_string())?,
    };
    Ok(count > 0)
}

async fn query_strings(
    pool: &DatabasePool,
    sql: &'static str,
    params: Vec<String>,
) -> Result<Vec<String>, String> {
    schema::ensure_table(pool).await?;
    let contents: Vec<String> = match pool.backend() {
        DatabaseBackend::Sqlite(p) => {
            let mut q = sqlx::query_scalar(sql);
            for v in &params {
                q = q.bind(v);
            }
            q.fetch_all(p).await.map_err(|e| e.to_string())?
        }
        DatabaseBackend::Turso(db) => {
            let c = db.connect().map_err(|e| e.to_string())?;
            let mut rows = c
                .query(
                    sql,
                    params
                        .into_iter()
                        .map(libsql::Value::Text)
                        .collect::<Vec<_>>(),
                )
                .await
                .map_err(|e| e.to_string())?;
            let mut out = vec![];
            while let Some(row) = rows.next().await.map_err(|e| e.to_string())? {
                out.push(row.get(0).map_err(|e| e.to_string())?);
            }
            out
        }
    };
    Ok(contents)
}

async fn query(
    pool: &DatabasePool,
    sql: &'static str,
    params: Vec<String>,
) -> Result<Vec<Report>, String> {
    query_strings(pool, sql, params)
        .await?
        .into_iter()
        .map(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
        .collect()
}

/// Read newest observations, scoped to the authenticated organization.
/// # Errors
/// Rejects invalid pagination, identities and storage failures.
pub async fn read_reports(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    limit: u32,
    offset: u32,
) -> Result<Vec<Report>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() || !(1..=100).contains(&limit) {
        return Err("organization and limit 1..100 required".into());
    }
    query(pool,"SELECT json_remove(content,'$.data.rawReport') FROM manifest_reports WHERE clerk_org_id=? AND manifest_id=? ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC LIMIT ? OFFSET ?",vec![org.into(),id.into(),limit.to_string(),offset.to_string()]).await
}

/// Read only the newest delivery snapshot, without unrelated reports hiding it.
/// # Errors
/// Rejects missing organization, malformed identity, and storage failures.
pub async fn read_delivery_snapshot(
    pool: &DatabasePool,
    org: &str,
    id: &str,
) -> Result<Option<crate::delivery::DeliverySnapshot>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    let reports = query(pool,
        "SELECT content FROM manifest_reports WHERE clerk_org_id=? AND manifest_id=? AND kind='delivery' ORDER BY observed_at DESC, fingerprint DESC LIMIT 1",
        vec![org.into(), id.into()],
    ).await?;
    Ok(reports.into_iter().find_map(|report| match report.data {
        crate::reports::ReportData::Delivery { snapshot } => Some(*snapshot),
        _ => None,
    }))
}

/// Read the newest `JUnit` observation for this collector and diagram commit.
/// # Errors
/// Rejects missing organization, malformed identity, and storage failures.
pub async fn read_verification_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    revision: Option<&str>,
) -> Result<Option<Report>, String> {
    let Some(revision) = revision.filter(|sha| crate::reports::is_full_commit_sha(sha)) else {
        return Ok(None);
    };

    latest_card_report(
        pool, org, id, collector_name, revision,
        "SELECT content FROM manifest_reports
         WHERE clerk_org_id=? AND manifest_id=? AND scope=? AND kind='tests'
           AND json_extract(content, '$.source')='junit'
           AND lower(json_extract(content, '$.commitSha')) = lower(?)
         ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC LIMIT 1",
    ).await
}

/// Prefer the exact code revision, falling back to the latest scan for context.
/// # Errors
/// Rejects missing organization, malformed identity, and storage failures.
pub async fn read_security_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    source: &str,
    revision: Option<&str>,
) -> Result<Option<(Report, Option<String>)>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    query_strings(
        pool,
        "SELECT json_array(json_remove(content,'$.data.rawReport'), CASE WHEN json_type(content,'$.data.rawReport')='text' THEN fingerprint END) FROM manifest_reports WHERE clerk_org_id=? AND manifest_id=? AND kind='security' AND scope=? AND json_extract(content, '$.source')=? ORDER BY (lower(json_extract(content, '$.commitSha')) = lower(?)) DESC, observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, (json_type(content,'$.data.rawReport')='text') DESC, fingerprint DESC LIMIT 1",
        vec![org.into(), id.into(), collector_name.into(), source.into(), revision.unwrap_or_default().into()],
    )
    .await?
    .into_iter()
    .next().map(|row| serde_json::from_str(&row).map_err(|e| e.to_string())).transpose()
}

/// Fetch an immutable scanner export in the active organization.
/// # Errors
/// Returns a storage error if the report cannot be read.
pub async fn read_raw_security_report(
    pool: &DatabasePool,
    org: &str,
    fingerprint: &str,
) -> Result<Option<String>, String> {
    if org.is_empty()
        || fingerprint.len() != 64
        || !fingerprint.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("invalid organization or report ID".into());
    }
    Ok(query_strings(pool, "SELECT json_extract(content,'$.data.rawReport') FROM manifest_reports WHERE clerk_org_id=? AND fingerprint=? AND kind='security' AND json_type(content,'$.data.rawReport')='text' LIMIT 1", vec![org.into(),fingerprint.into()]).await?.into_iter().next())
}

/// Read CI check evidence for this collector and diagram commit.
/// # Errors
/// Rejects missing organizations, malformed identities, and storage failures.
pub async fn read_health_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    revision: Option<&str>,
) -> Result<Option<Report>, String> {
    let Some(revision) = revision.filter(|sha| crate::reports::is_full_commit_sha(sha)) else {
        return Ok(None);
    };

    latest_card_report(
        pool, org, id, collector_name, revision,
        "SELECT content FROM manifest_reports
         WHERE clerk_org_id=? AND manifest_id=? AND scope=? AND kind='health'
           AND lower(json_extract(content, '$.commitSha')) = lower(?)
         ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC LIMIT 1",
    ).await
}

/// Read only presence observations from the declared environment and collector.
/// # Errors
/// Rejects missing organizations, malformed identities, and storage failures.
pub async fn read_secret_presence_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    environment: &str,
) -> Result<Option<Report>, String> {
    latest_card_report(
        pool, org, id, collector_name, environment,
        "SELECT content FROM manifest_reports
         WHERE clerk_org_id=? AND manifest_id=? AND scope=? AND kind='secretPresence'
           AND json_extract(content, '$.data.environment')=?
         ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC LIMIT 1",
    ).await
}

/// Read the latest settings snapshot in each environment for a declared layer.
///
/// # Errors
/// Rejects missing organizations, malformed identities, and storage failures.
pub async fn read_settings_reports(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
) -> Result<Vec<Report>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    query(
        pool,
        "SELECT content FROM (
           SELECT content, row_number() OVER (
             PARTITION BY json_extract(content, '$.data.environment')
             ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC
           ) AS position
           FROM manifest_reports
           WHERE clerk_org_id=? AND manifest_id=? AND scope=? AND kind='settings'
         ) WHERE position=1",
        vec![org.into(), id.into(), collector_name.into()],
    ).await
}

/// Apply the same tenant and manifest validation for the card evidence queries.
async fn latest_card_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    selector: &str,
    sql: &'static str,
) -> Result<Option<Report>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    Ok(query(
        pool,
        sql,
        vec![
            org.into(),
            id.into(),
            collector_name.into(),
            selector.into(),
        ],
    )
    .await?
    .into_iter()
    .next())
}

/// Read the latest live metrics window for this collector and configuration.
/// # Errors
/// Rejects a missing organization, invalid manifest ID, or storage failure.
pub async fn read_metrics_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    configuration_id: &str,
) -> Result<Option<Report>, String> {
    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    Ok(query(
        pool,
        "SELECT content FROM manifest_reports
         WHERE clerk_org_id=? AND manifest_id=? AND kind='metrics' AND scope=?
           AND json_extract(content, '$.data.configurationId')=?
         ORDER BY observed_at DESC,
           (SELECT count(*) FROM json_each(content, '$.data.series')
            WHERE json_extract(value, '$.status')='failed') ASC,
           recorded_at DESC, fingerprint DESC LIMIT 1",
        vec![
            org.into(),
            id.into(),
            collector_name.into(),
            configuration_id.into(),
        ],
    )
    .await?
    .into_iter()
    .next())
}

/// Read the latest k6 evidence for this collector, scenario, environment, and commit.
/// # Errors
/// Rejects missing organization, malformed identity, and storage failures.
pub async fn read_performance_report(
    pool: &DatabasePool,
    org: &str,
    id: &str,
    collector_name: &str,
    scenario: &str,
    environment: &str,
    revision: Option<&str>,
) -> Result<Option<Report>, String> {
    let Some(revision) = revision.filter(|sha| crate::reports::is_full_commit_sha(sha)) else {
        return Ok(None);
    };

    crate::reports::validate_manifest_id(id)?;
    if org.is_empty() {
        return Err("active organization required".into());
    }
    Ok(query(
        pool,
        "SELECT content FROM manifest_reports
         WHERE clerk_org_id=? AND manifest_id=? AND kind='performance' AND scope=?
           AND json_extract(content, '$.source')='k6'
           AND json_extract(content, '$.data.scenario')=?
           AND json_extract(content, '$.data.environment')=?
           AND lower(json_extract(content, '$.commitSha')) = lower(?)
         ORDER BY observed_at DESC, CAST(json_extract(content, '$.attempt') AS INTEGER) DESC, fingerprint DESC LIMIT 1",
        vec![org.into(), id.into(), collector_name.into(), scenario.into(), environment.into(), revision.into()],
    )
    .await?
    .into_iter()
    .next())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::reports::ReportData;
    fn principal(org: &str) -> ManifestRequestContext {
        ManifestRequestContext {
            clerk_user_id: "u".into(),
            clerk_org_id: org.into(),
            clerk_org_slug: None,
            clerk_org_role: Some("org:admin".into()),
            clerk_org_permissions: vec![],
        }
    }
    fn report(time: &str, passing: u64) -> Result<Report, String> {
        Ok(Report {
            schema_version: 1,
            source: "junit".into(),
            scope: "unit".into(),
            run_id: "1".into(),
            attempt: 1,
            commit_sha: None,
            branch: Some("main".into()),
            observed_at: time.parse().map_err(|_| "time")?,
            report_url: None,
            data: ReportData::Tests {
                passing,
                failing: 0,
                errors: 0,
                skipped: 0,
                duration: 1.0,
                cases: vec![],
            },
        })
    }
    #[tokio::test]
    async fn reports_are_durable_deduplicated_ordered_and_isolated()
    -> Result<(), Box<dyn std::error::Error>> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("reports.db");
        let pool = super::super::connect_sqlite_path(&path).await?;
        let r = report("2026-09-08T10:00:00Z", 5)?;
        assert!(record_report(&pool, &principal("a"), "api", r.clone()).await?);
        assert!(!record_report(&pool, &principal("a"), "api", r.clone()).await?);
        assert!(
            record_report(
                &pool,
                &principal("a"),
                "api",
                report("2026-09-07T10:00:00Z", 1)?
            )
            .await?
        );
        assert!(read_reports(&pool, "b", "api", 100, 0).await?.is_empty());
        let mut unauthorized = principal("a");
        unauthorized.clerk_org_role = Some("org:viewer".into());
        assert!(
            record_report(&pool, &unauthorized, "api", r.clone())
                .await
                .is_err()
        );
        assert!(read_reports(&pool, "a", "api", 0, 0).await.is_err());
        drop(pool);
        let pool = super::super::connect_sqlite_path(&path).await?;
        assert_eq!(read_reports(&pool, "a", "api", 100, 0).await?.len(), 2);
        Ok(())
    }
    #[tokio::test]
    async fn delivery_snapshots_are_scoped_and_retry_stable()
    -> Result<(), Box<dyn std::error::Error>> {
        let directory = tempfile::tempdir()?;
        let pool = super::super::connect_sqlite_path(&directory.path().join("delivery.db")).await?;
        let mut snapshot =
            crate::delivery::DeliverySnapshot::new("github.com".into(), "example/api".into());
        let newer_time = snapshot.observed_at;
        let delivery = Report {
            schema_version: 1,
            source: "github".into(),
            scope: "example/api".into(),
            run_id: "snapshot-1".into(),
            attempt: 1,
            commit_sha: None,
            branch: None,
            observed_at: snapshot.observed_at,
            report_url: None,
            data: ReportData::Delivery {
                snapshot: Box::new(snapshot.clone()),
            },
        };
        assert!(record_report(&pool, &principal("a"), "api", delivery.clone()).await?);
        assert!(!record_report(&pool, &principal("a"), "api", delivery.clone()).await?);
        assert!(read_delivery_snapshot(&pool, "b", "api").await?.is_none());
        snapshot.observed_at -= chrono::Duration::days(1);
        let older = Report {
            observed_at: snapshot.observed_at,
            data: ReportData::Delivery {
                snapshot: Box::new(snapshot),
            },
            ..delivery
        };
        assert!(record_report(&pool, &principal("a"), "api", older).await?);
        let latest = read_delivery_snapshot(&pool, "a", "api")
            .await?
            .ok_or("missing snapshot")?;
        assert_eq!(latest.observed_at, newer_time);
        Ok(())
    }
}
