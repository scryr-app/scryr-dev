//! Lazy initialization for the shared collector activity store.

use async_graphql::{Context, Error, Result};
use crystal_core::persistence::{DatabasePool, ensure_collector_activity_table};
use tokio::sync::OnceCell;

/// Initialize the lease table once per server. The lease rows are shared across servers.
#[derive(Default)]
pub(crate) struct ActivitySchema(OnceCell<()>);

/// Return the persistence backend after preparing its activity schema.
pub(crate) async fn pool<'a>(ctx: &'a Context<'_>) -> Result<&'a DatabasePool> {
    let pool = ctx.data::<DatabasePool>()?;
    ctx.data::<ActivitySchema>()?
        .0
        .get_or_try_init(|| ensure_collector_activity_table(pool))
        .await
        .map_err(Error::new)?;
    Ok(pool)
}

#[cfg(test)]
mod tests {
    use super::ActivitySchema;
    use crate::roots::{MutationRoot, QueryRoot, SubscriptionRoot};
    use async_graphql::{Request, Schema};
    use crystal_core::{manifest::ManifestRequestContext, persistence::DatabasePool};
    use serde_json::json;
    use uuid::Uuid;

    fn organization(id: &str, role: &str) -> ManifestRequestContext {
        ManifestRequestContext {
            clerk_user_id: "user".into(),
            clerk_org_id: id.into(),
            clerk_org_slug: None,
            clerk_org_role: Some(role.into()),
            clerk_org_permissions: vec![],
        }
    }

    #[tokio::test]
    async fn activity_queries_are_scoped_and_concurrent_runs_finish_independently()
    -> Result<(), Box<dyn std::error::Error>> {
        let sqlite = sqlx::SqlitePool::connect("sqlite::memory:").await?;
        let schema = Schema::build(
            QueryRoot,
            MutationRoot::default(),
            SubscriptionRoot::default(),
        )
        .data(DatabasePool::Sqlite(sqlite))
        .data(ActivitySchema::default())
        .finish();
        let org = organization("org_a", "org:admin");
        let other_org = organization("org_b", "org:admin");
        let update = |run_id: Uuid, phase| {
            Request::new(format!(
                "mutation {{ recordCollectorActivity(manifestId: \"service/api\", runId: \"{run_id}\", phase: {phase}) }}"
            ))
        };
        let query = "{ activeCollectorManifestIds }";
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();

        let anonymous = schema.execute(query).await;
        assert!(
            anonymous
                .errors
                .iter()
                .any(|error| error.message.contains("ManifestRequestContext"))
        );
        let unauthorized = update(first, "STARTED").data(organization("org_a", "org:member"));
        let unauthorized = schema.execute(unauthorized).await;
        assert!(
            unauthorized.errors.iter().any(|error| error.message
                == "active organization role cannot report collector activity")
        );
        for run in [first, second] {
            let start = schema
                .execute(update(run, "STARTED").data(org.clone()))
                .await;
            assert_eq!(
                start.data.into_json()?,
                json!({"recordCollectorActivity": true})
            );
        }
        let other = schema.execute(Request::new(query).data(other_org)).await;
        assert_eq!(
            other.data.into_json()?,
            json!({"activeCollectorManifestIds": []})
        );
        for (run, remaining) in [(first, json!(["service/api"])), (second, json!([]))] {
            let finish = schema
                .execute(update(run, "FINISHED").data(org.clone()))
                .await;
            assert_eq!(
                finish.data.into_json()?,
                json!({"recordCollectorActivity": true})
            );
            let remaining_runs = schema.execute(Request::new(query).data(org.clone())).await;
            assert_eq!(
                remaining_runs.data.into_json()?,
                json!({"activeCollectorManifestIds": remaining})
            );
        }
        Ok(())
    }
}
