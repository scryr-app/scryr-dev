//! Local one-shot and interval collection for manifest-declared integrations.
use super::observations::{delivery, health, junit, k6, secret_presence, trivy};
use crate::args::CollectArgs;
use serde::Deserialize;
use serde_json::Value;
use std::{collections::HashSet, num::NonZeroU32, time::Duration};
use tokio::time::Instant;

/// Supported collectors in the manifest's collection list.
#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Provider {
    /// GitHub build, release, and deployment records.
    GithubDelivery,
    /// Local `JUnit` XML test evidence.
    Junit,
    /// Local Trivy JSON security evidence.
    Trivy,
    /// Local k6 JSON performance evidence.
    K6,
    /// Local JSON with lint, type-check and test statuses.
    Health,
    /// Presence of declared secret names in the runner environment.
    SecretPresence,
}

/// Local runner settings emitted by the Python SDK.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Collection {
    /// Project-wide CLI selector.
    name: String,
    /// Collector implemented by the local runner.
    provider: Provider,
    /// Delay after each attempt, or manual-only when absent.
    every_seconds: Option<NonZeroU32>,
    /// Name of the local credential variable.
    token_env: Option<String>,
    /// Manifest-relative file for a health or `JUnit` collection.
    report_path: Option<String>,
    /// Display name for a `JUnit` Health card. The collection name remains its report scope.
    label: Option<String>,
}

/// A validated integration bound to its source manifest and next run time.
struct Job<'a> {
    /// Owning manifest supplies the provider configuration and stable identity.
    manifest: &'a Value,
    /// Schedule and credential selection for this job.
    collection: Collection,
    /// Earliest next collection time on the monotonic clock.
    due: Instant,
}

/// Validate all names before contacting a provider or storing observations.
fn discover<'a>(
    manifests: &'a Value,
    selector: Option<&str>,
    watch: bool,
) -> Result<Vec<Job<'a>>, String> {
    let mut jobs = Vec::new();
    let mut names = HashSet::new();
    let due = Instant::now();
    for manifest in manifests
        .as_array()
        .ok_or("Missing manifest declarations")?
    {
        let mut collections: Vec<Collection> = serde_json::from_value(
            manifest
                .get("collections")
                .cloned()
                .unwrap_or_else(|| serde_json::json!([])),
        )
        .map_err(|e| format!("Invalid collection settings: {e}"))?;
        if !manifest["delivery"].is_null()
            && !collections
                .iter()
                .any(|collection| collection.provider == Provider::GithubDelivery)
        {
            collections.push(Collection {
                name: manifest["manifestId"]
                    .as_str()
                    .ok_or("Delivery requires manifest_id")?
                    .into(),
                provider: Provider::GithubDelivery,
                every_seconds: None,
                token_env: None,
                report_path: None,
                label: None,
            });
        }
        for collection in collections {
            if !names.insert(collection.name.clone()) {
                return Err(format!("Duplicate integration name: {}", collection.name));
            }
            let section = match collection.provider {
                Provider::GithubDelivery => Some("delivery"),
                Provider::Junit if collection.report_path.is_none() => Some("verification"),
                Provider::Trivy => Some("security"),
                Provider::K6 => Some("performance"),
                Provider::SecretPresence => Some("secrets"),
                Provider::Junit | Provider::Health => None,
            };
            if let Some(section) = section
                && manifest[section].is_null()
            {
                return Err(format!(
                    "{} requires a {section} declaration",
                    collection.name
                ));
            }
            if collection.provider != Provider::GithubDelivery && collection.token_env.is_some() {
                return Err(format!(
                    "{}: only GitHub delivery collections use tokenEnv",
                    collection.name
                ));
            }
            if collection.provider != Provider::Junit && collection.label.is_some() {
                return Err(format!(
                    "{}: label is only supported for JUnit collections",
                    collection.name
                ));
            }
            if collection.provider != Provider::Junit
                && (collection.provider == Provider::Health) != collection.report_path.is_some()
            {
                return Err(format!(
                    "{}: reportPath is required for health collections and only supported for health and JUnit collections",
                    collection.name
                ));
            }
            if selector.is_none_or(|name| name == collection.name)
                && (!watch || collection.every_seconds.is_some())
            {
                jobs.push(Job {
                    manifest,
                    collection,
                    due,
                });
            }
        }
    }
    if selector.is_some_and(|name| !names.contains(name)) {
        return Err(format!(
            "Unknown integration: {}",
            selector.unwrap_or_default()
        ));
    }
    if jobs.is_empty() {
        return Err(if watch {
            "No selected integration has a schedule"
        } else {
            "No integrations configured"
        }
        .into());
    }
    Ok(jobs)
}

/// Load the local entrypoint once, then run each due integration sequentially.
pub(super) async fn run(args: CollectArgs) -> Result<(), String> {
    let project = super::workflow::Project::new(args.common.clone())?;
    let envelope: Value = serde_json::from_str(&project.json()?).map_err(|e| e.to_string())?;
    let mut jobs = discover(&envelope["manifests"], args.name.as_deref(), args.watch)?;
    let checks_secret_presence = jobs
        .iter()
        .any(|job| job.collection.provider == Provider::SecretPresence);
    if checks_secret_presence && args.environment.is_none() {
        return Err("Secret presence collection requires --environment".into());
    }
    if !checks_secret_presence && args.environment.is_some() {
        return Err("--environment requires a secret presence collection".into());
    }
    if args.report_url.is_some()
        && !jobs
            .iter()
            .any(|job| job.collection.provider == Provider::K6)
    {
        return Err("--report-url requires a named k6 collection".into());
    }
    if args.delivery.file.is_some() && jobs.len() != 1 {
        return Err("Select one integration by name when importing a snapshot with --file".into());
    }
    if args.delivery.has_overrides()
        && !jobs
            .iter()
            .any(|job| job.collection.provider == Provider::GithubDelivery)
    {
        return Err("Delivery options require a GitHub delivery integration".into());
    }
    loop {
        let mut failures = Vec::new();
        for job in &mut jobs {
            if job.due > Instant::now() {
                continue;
            }
            let result = match job.collection.provider {
                Provider::GithubDelivery => {
                    delivery::run_manifest(&args, job.manifest, job.collection.token_env.as_deref())
                        .await
                }
                Provider::Junit => {
                    junit::run_manifest(
                        &args,
                        &project.file,
                        job.manifest,
                        &job.collection.name,
                        job.collection.report_path.as_deref(),
                    )
                    .await
                }
                Provider::Trivy => {
                    trivy::run_manifest(&args, &project.file, job.manifest, &job.collection.name)
                        .await
                }
                Provider::K6 => {
                    k6::run_manifest(&args, &project.file, job.manifest, &job.collection.name).await
                }
                Provider::Health => {
                    health::run_manifest(
                        &args,
                        &project.file,
                        job.manifest,
                        &job.collection.name,
                        job.collection.report_path.as_deref(),
                    )
                    .await
                }
                Provider::SecretPresence => {
                    secret_presence::run_manifest(&args, job.manifest, &job.collection.name).await
                }
            };
            if let Err(error) = result {
                let message = format!("{}: {error}", job.collection.name);
                if args.watch {
                    eprintln!("{message}");
                } else {
                    failures.push(message);
                }
            }
            if let Some(interval) = job.collection.every_seconds {
                job.due = Instant::now() + Duration::from_secs(u64::from(interval.get()));
            }
        }
        if !args.watch {
            return if failures.is_empty() {
                Ok(())
            } else {
                Err(failures.join("\n"))
            };
        }
        if let Some(next) = jobs.iter().map(|job| job.due).min() {
            tokio::time::sleep_until(next).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn discovery_filters_manual_and_scheduled_integrations() -> Result<(), String> {
        let manifests = json!([
            {"manifestId":"legacy", "delivery":{}},
            {"manifestId":"api", "delivery":{}, "collections":[
                {"name":"builds","provider":"github-delivery","everySeconds":60,"tokenEnv":"API_GH"}
            ]}
        ]);
        assert_eq!(discover(&manifests, None, false)?.len(), 2);
        let scheduled = discover(&manifests, None, true)?;
        assert_eq!(scheduled.len(), 1);
        assert_eq!(scheduled[0].collection.token_env.as_deref(), Some("API_GH"));
        assert!(discover(&manifests, Some("legacy"), true).is_err());
        assert_eq!(discover(&manifests, Some("legacy"), false)?.len(), 1);
        assert!(discover(&manifests, Some("missing"), false).is_err());
        let duplicates = json!([manifests[0], manifests[0]]);
        assert!(discover(&duplicates, None, false).is_err());
        Ok(())
    }

    #[test]
    fn junit_collections_can_select_independent_reports_on_one_block() -> Result<(), String> {
        let manifests = json!([{"manifestId": "storefront", "collections": [
            {"name":"unit","provider":"junit","label":"Unit Tests","reportPath":"unit.xml"},
            {"name":"browser","provider":"junit","label":"Playwright","reportPath":"browser.xml"}
        ]}]);
        let jobs = discover(&manifests, None, false)?;
        assert_eq!(jobs.len(), 2);
        assert_eq!(jobs[0].collection.report_path.as_deref(), Some("unit.xml"));
        assert_eq!(
            jobs[1].collection.report_path.as_deref(),
            Some("browser.xml")
        );
        Ok(())
    }

    #[test]
    fn discovery_supports_all_providers_on_the_same_manifest() -> Result<(), String> {
        let manifests = json!([{
            "manifestId": "api", "delivery": {}, "verification": {"reportPath": "results.xml"},
            "security": {"reportPath": "trivy.json"},
            "performance": {"reportPath": "k6.json", "scenario": "Checkout", "environment": "staging"},
            "secrets": [{"name":"API_TOKEN","environment":"staging"}],
            "collections": [
                {"name":"api-tests", "provider":"junit", "everySeconds":60},
                {"name":"api-security", "provider":"trivy"},
                {"name":"api-performance", "provider":"k6"},
                {"name":"api-health", "provider":"health", "reportPath":"health.json"},
                {"name":"api-secrets", "provider":"secret-presence"}
            ]
        }]);
        let jobs = discover(&manifests, None, false)?;
        assert_eq!(jobs.len(), 6);
        assert_eq!(discover(&manifests, Some("api-health"), false)?.len(), 1);
        assert_eq!(discover(&manifests, Some("api-secrets"), false)?.len(), 1);
        assert_eq!(discover(&manifests, Some("api-tests"), true)?.len(), 1);
        assert_eq!(discover(&manifests, Some("api-security"), false)?.len(), 1);
        assert_eq!(
            discover(&manifests, Some("api-performance"), false)?.len(),
            1
        );
        assert_eq!(discover(&manifests, Some("api"), false)?.len(), 1);
        Ok(())
    }
}
