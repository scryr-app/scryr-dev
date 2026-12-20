//! Run manifest-declared collectors on demand or at intervals.
mod activity;

use super::observations::{
    delivery, health, junit, k6, metrics, secret_presence, security, settings, trivy,
};
use crate::args::CollectArgs;
use serde::Deserialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashSet},
    num::NonZeroU32,
    time::Duration,
};
use tokio::time::Instant;

/// Provider implementations for collectors.
#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Provider {
    /// GitHub build, release, and deployment records.
    GithubDelivery,
    /// Local `JUnit` XML test evidence.
    Junit,
    /// Local Trivy JSON security evidence.
    Trivy,
    /// SARIF static analysis results.
    Sarif,
    /// `CycloneDX` vulnerability data or an SBOM to scan.
    Cyclonedx,
    /// SPDX vulnerability data or an SBOM to scan.
    Spdx,
    /// GitHub Dependabot or code scanning alerts.
    GithubVulnerabilities,
    /// Local k6 JSON performance evidence.
    K6,
    /// Time windows from a configured metrics backend.
    Metrics,
    /// Local JSON with lint, type-check and test statuses.
    Health,
    /// Presence of declared secret names in the runner environment.
    SecretPresence,
    /// Public environment variables and secret names from a projected CLI report.
    Settings,
}

/// Local runner settings emitted by the Python SDK.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Collector {
    /// Project-wide CLI selector.
    name: String,
    /// Evidence source implemented by the local runner.
    provider: Provider,
    /// Delay after each attempt, or manual-only when absent.
    every_seconds: Option<NonZeroU32>,
    /// Name of the local credential variable.
    token_env: Option<String>,
    /// Manifest-relative file for a health or `JUnit` collector.
    report_path: Option<String>,
    /// A local DAG function reference. Never executable source.
    job: Option<String>,
    /// Display title for a `JUnit` Health card. The collector identifier is its report scope.
    label: Option<String>,
    /// Explicit GitHub repository; otherwise use the delivery repository.
    github_repository: Option<crystal_core::delivery::GitHubRepository>,
    /// Select a repository alert stream.
    github_alerts: Option<security::GitHubAlerts>,
    /// File or directory within the repository used to scope alerts.
    github_path: Option<String>,
    /// Public source names and their corresponding logical variable names.
    public_env_vars: Option<BTreeMap<String, String>>,
    /// Validated configuration and its identity for live metrics collection.
    metrics: Option<metrics::Declaration>,
}

/// A validated collector bound to its source manifest and next run time.
struct Job<'a> {
    /// Owning manifest supplies the provider configuration and stable identity.
    manifest: &'a Value,
    /// Schedule and credential selection for this job.
    collector: Collector,
    /// Earliest next run on the monotonic clock.
    due: Instant,
}

/// Validate the selected provider's manifest declarations before collection.
fn validate_collector(manifest: &Value, collector: &Collector) -> Result<(), String> {
    if let Some(job) = &collector.job
        && (job.trim().is_empty()
            || collector.provider != Provider::Junit
            || collector.report_path.is_some())
    {
        return Err(format!(
            "{}: job requires a JUnit collector without reportPath",
            collector.name
        ));
    }
    let section = match collector.provider {
        Provider::GithubDelivery => Some("delivery"),
        Provider::Junit if collector.report_path.is_none() && collector.job.is_none() => {
            Some("verification")
        }
        Provider::Trivy if collector.report_path.is_none() => Some("security"),
        Provider::K6 => Some("performance"),
        Provider::SecretPresence => Some("secrets"),
        Provider::Junit
        | Provider::Health
        | Provider::Metrics
        | Provider::Settings
        | Provider::Trivy
        | Provider::Sarif
        | Provider::Cyclonedx
        | Provider::Spdx
        | Provider::GithubVulnerabilities => None,
    };
    if let Some(section) = section
        && manifest[section].is_null()
    {
        return Err(format!(
            "{} requires a {section} declaration",
            collector.name
        ));
    }
    if !matches!(
        collector.provider,
        Provider::GithubDelivery | Provider::GithubVulnerabilities
    ) && collector.token_env.is_some()
    {
        return Err(format!(
            "{}: only GitHub collectors use tokenEnv",
            collector.name
        ));
    }
    if collector.provider != Provider::Junit && collector.label.is_some() {
        return Err(format!(
            "{}: label is only supported for JUnit collectors",
            collector.name
        ));
    }
    let needs_path = matches!(
        collector.provider,
        Provider::Health
            | Provider::Sarif
            | Provider::Cyclonedx
            | Provider::Spdx
            | Provider::Settings
    );
    if (needs_path && collector.report_path.is_none())
        || (!needs_path
            && !matches!(collector.provider, Provider::Junit | Provider::Trivy)
            && collector.report_path.is_some())
    {
        return Err(format!(
            "{}: invalid reportPath for collector",
            collector.name
        ));
    }
    if collector.provider != Provider::Settings && collector.public_env_vars.is_some() {
        return Err("publicEnvVars requires a settings collector".into());
    }
    if (collector.provider == Provider::Metrics) != collector.metrics.is_some() {
        return Err(format!(
            "{}: metrics settings are required for metrics collectors only",
            collector.name
        ));
    }
    if collector.provider != Provider::GithubVulnerabilities
        && (collector.github_repository.is_some()
            || collector.github_alerts.is_some()
            || collector.github_path.is_some())
    {
        return Err(format!(
            "{}: GitHub alert settings require github-vulnerabilities",
            collector.name
        ));
    }
    Ok(())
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
        let mut collectors: Vec<Collector> = serde_json::from_value(
            manifest
                .get("collectors")
                .cloned()
                .unwrap_or_else(|| serde_json::json!([])),
        )
        .map_err(|e| format!("Invalid collector settings: {e}"))?;
        if !manifest["delivery"].is_null()
            && !collectors
                .iter()
                .any(|collector| collector.provider == Provider::GithubDelivery)
        {
            collectors.push(Collector {
                name: manifest["manifestId"]
                    .as_str()
                    .ok_or("Delivery requires a manifest identifier")?
                    .into(),
                provider: Provider::GithubDelivery,
                every_seconds: None,
                token_env: None,
                report_path: None,
                job: None,
                label: None,
                github_repository: None,
                github_alerts: None,
                github_path: None,
                public_env_vars: None,
                metrics: None,
            });
        }
        for collector in collectors {
            if !names.insert(collector.name.clone()) {
                return Err(format!(
                    "Duplicate collector identifier: {}",
                    collector.name
                ));
            }
            validate_collector(manifest, &collector)?;
            if selector.is_none_or(|name| name == collector.name)
                && (!watch || collector.every_seconds.is_some())
            {
                jobs.push(Job {
                    manifest,
                    collector,
                    due,
                });
            }
        }
    }
    if selector.is_some_and(|name| !names.contains(name)) {
        return Err(format!(
            "Unknown collector: {}",
            selector.unwrap_or_default()
        ));
    }
    if jobs.is_empty() {
        return Err(if watch {
            "No selected collector has a schedule"
        } else {
            "No collectors configured"
        }
        .into());
    }
    Ok(jobs)
}

/// Load the local entrypoint once, then run each due collector sequentially.
pub(super) async fn run(args: CollectArgs) -> Result<(), String> {
    let start = Instant::now();
    let project = super::workflow::Project::new(args.common.clone())?;
    let envelope: Value = serde_json::from_str(&project.json()?).map_err(|e| e.to_string())?;
    let mut jobs = discover(&envelope["manifests"], args.name.as_deref(), args.watch)?;
    let checks_secret_presence = jobs
        .iter()
        .any(|job| job.collector.provider == Provider::SecretPresence);
    if checks_secret_presence && args.environment.is_none() {
        return Err("Secret presence collector requires --environment".into());
    }
    if !checks_secret_presence && args.environment.is_some() {
        return Err("--environment requires a secret presence collector".into());
    }
    if args.report_url.is_some()
        && !jobs
            .iter()
            .any(|job| job.collector.provider == Provider::K6)
    {
        return Err("--report-url requires a named k6 collector".into());
    }
    if args.delivery.file.is_some() && jobs.len() != 1 {
        return Err("Select one collector by name when importing a snapshot with --file".into());
    }
    if args.delivery.has_overrides()
        && !jobs
            .iter()
            .any(|job| job.collector.provider == Provider::GithubDelivery)
    {
        return Err("Delivery options require a GitHub delivery collector".into());
    }
    if args.plan || args.runtime.is_some() {
        return run_dag(&args, &project, &jobs, start).await;
    }
    if let Some(job) = jobs.iter().find(|job| job.collector.job.is_some()) {
        return Err(format!(
            "Select {} by name with --runtime or --plan",
            job.collector.name
        ));
    }
    loop {
        let mut failures = Vec::new();
        for job in &mut jobs {
            if job.due > Instant::now() {
                continue;
            }
            let result = activity::track(
                &args,
                job.manifest["manifestId"].as_str(),
                collect_job(&args, &project.file, job),
            )
            .await;
            if let Err(error) = result {
                let message = format!("{}: {error}", job.collector.name);
                if args.watch {
                    eprintln!("{message}");
                } else {
                    failures.push(message);
                }
            }
            if let Some(interval) = job.collector.every_seconds {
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

/// Compile only the selected local plan. Planning bypasses even activity reporting.
async fn run_dag(
    args: &CollectArgs,
    project: &super::workflow::Project,
    jobs: &[Job<'_>],
    start: Instant,
) -> Result<(), String> {
    let [job] = jobs else {
        return Err("Select one job collector by name".into());
    };
    if !project.file.ends_with("index.scry") {
        return Err("Job plans require the index.scry entrypoint".into());
    }
    if job.collector.job.is_none() {
        return Err("--plan and --runtime require a job-backed JUnit collector".into());
    }
    let plan = project
        .executor
        .job_plan(&project.root, &project.file, &job.collector.name)?;
    if plan["version"] != 1
        || plan["collector"] != job.collector.name
        || plan["manifest"] != job.manifest["manifestId"]
    {
        return Err("Job plan does not match the selected collector or schema version".into());
    }
    eprintln!(
        "scryr-job {}",
        serde_json::json!({"phase":"plan","ms":start.elapsed().as_millis()})
    );
    if args.plan {
        println!(
            "{}",
            serde_json::to_string_pretty(&plan).map_err(|e| e.to_string())?
        );
        return Ok(());
    }
    activity::track(
        args,
        job.manifest["manifestId"].as_str(),
        junit::run_plan(args, &project.file, &plan),
    )
    .await
}

/// Execute one collector independently of scheduling and failure aggregation.
async fn collect_job(
    args: &CollectArgs,
    entrypoint: &std::path::Path,
    job: &Job<'_>,
) -> Result<(), String> {
    match job.collector.provider {
        Provider::GithubDelivery => {
            delivery::run_manifest(args, job.manifest, job.collector.token_env.as_deref()).await
        }
        Provider::Junit => {
            junit::run_manifest(
                args,
                entrypoint,
                job.manifest,
                &job.collector.name,
                job.collector.report_path.as_deref(),
            )
            .await
        }
        Provider::Trivy => {
            trivy::run_manifest(
                args,
                entrypoint,
                job.manifest,
                &job.collector.name,
                job.collector.report_path.as_deref(),
            )
            .await
        }
        Provider::Sarif
        | Provider::Cyclonedx
        | Provider::Spdx
        | Provider::GithubVulnerabilities => collect_security(args, entrypoint, job).await,
        Provider::K6 => k6::run_manifest(args, entrypoint, job.manifest, &job.collector.name).await,
        Provider::Metrics => {
            metrics::run_manifest(
                args,
                job.manifest,
                &job.collector.name,
                job.collector
                    .metrics
                    .as_ref()
                    .ok_or("Missing metrics settings")?,
            )
            .await
        }
        Provider::Health => {
            health::run_manifest(
                args,
                entrypoint,
                job.manifest,
                &job.collector.name,
                job.collector.report_path.as_deref(),
            )
            .await
        }
        Provider::Settings => {
            settings::run_manifest(
                args,
                entrypoint,
                job.manifest,
                &job.collector.name,
                job.collector.report_path.as_deref(),
                job.collector.public_env_vars.clone().unwrap_or_default(),
            )
            .await
        }
        Provider::SecretPresence => {
            secret_presence::run_manifest(args, job.manifest, &job.collector.name).await
        }
    }
}

/// Bind a standards-based report or GitHub alert stream to the declared manifest.
async fn collect_security(
    args: &CollectArgs,
    entrypoint: &std::path::Path,
    job: &Job<'_>,
) -> Result<(), String> {
    let id = job.manifest["manifestId"]
        .as_str()
        .ok_or("Missing manifest ID")?;
    let collector = &job.collector;
    let source = match collector.provider {
        Provider::Sarif => "sarif",
        Provider::Cyclonedx => "cyclonedx",
        Provider::Spdx => "spdx",
        _ => {
            let repo = collector.github_repository.clone().map_or_else(
                || {
                    serde_json::from_value(job.manifest["delivery"]["repository"].clone())
                        .map_err(|e| format!("Invalid GitHub repository: {e}"))
                },
                Ok,
            )?;
            return security::run_github(
                args,
                id,
                &collector.name,
                repo,
                collector.github_alerts.unwrap_or_default(),
                collector.github_path.as_deref(),
                collector.token_env.as_deref(),
            )
            .await;
        }
    };
    let path = collector
        .report_path
        .as_deref()
        .ok_or("Missing report path")?;
    security::run_file(args, entrypoint, id, &collector.name, source, path).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn discovery_filters_manual_and_scheduled_collectors() -> Result<(), String> {
        let manifests = json!([
            {"manifestId":"legacy", "delivery":{}},
            {"manifestId":"api", "delivery":{}, "collectors":[
                {"name":"builds","provider":"github-delivery","everySeconds":60,"tokenEnv":"API_GH"}
            ]}
        ]);
        assert_eq!(discover(&manifests, None, false)?.len(), 2);
        let scheduled = discover(&manifests, None, true)?;
        assert_eq!(scheduled.len(), 1);
        assert_eq!(scheduled[0].collector.token_env.as_deref(), Some("API_GH"));
        assert!(discover(&manifests, Some("legacy"), true).is_err());
        assert_eq!(discover(&manifests, Some("legacy"), false)?.len(), 1);
        assert!(discover(&manifests, Some("missing"), false).is_err());
        let duplicates = json!([manifests[0], manifests[0]]);
        assert!(discover(&duplicates, None, false).is_err());
        Ok(())
    }

    #[test]
    fn discovery_requires_metrics_settings_for_the_metrics_provider() -> Result<(), String> {
        let mut manifests = json!([{"manifestId": "api", "collectors": [{
            "name": "live",
            "provider": "metrics",
            "metrics": {
                "source": {"kind": "prometheus", "endpoint": "http://localhost:9090"},
                "environment": "local",
                "windowSeconds": 60,
                "stepSeconds": 5,
                "timeoutSeconds": 10,
                "queries": [{"name": "Requests", "expression": "sum(rate(requests[1m]))", "unit": "1/s"}]
            }
        }]}]);
        let collector = &manifests[0]["collectors"][0];
        assert_eq!(discover(&manifests, Some("live"), false)?.len(), 1);
        let mut mismatched = collector.clone();
        mismatched["provider"] = json!("k6");
        let wrong_provider =
            json!([{"manifestId": "api", "performance": {}, "collectors": [mismatched]}]);
        assert!(discover(&wrong_provider, None, false).is_err());
        manifests[0]["collectors"][0]["metrics"] = Value::Null;
        assert!(discover(&manifests, None, false).is_err());
        Ok(())
    }

    #[test]
    fn job_collector_uses_a_dag_instead_of_a_local_report() -> Result<(), String> {
        let mut manifests = json!([{"manifestId":"web","collectors":[
            {"name":"integration","provider":"junit","job":"web_ci"}
        ]}]);
        assert_eq!(discover(&manifests, Some("integration"), false)?.len(), 1);
        manifests[0]["collectors"][0]["reportPath"] = json!("old.xml");
        assert!(discover(&manifests, None, false).is_err());
        manifests[0]["collectors"][0]["provider"] = json!("health");
        assert!(discover(&manifests, None, false).is_err());
        Ok(())
    }

    #[test]
    fn junit_collectors_can_select_independent_reports_on_one_block() -> Result<(), String> {
        let manifests = json!([{"manifestId": "storefront", "collectors": [
            {"name":"unit","provider":"junit","label":"Unit Tests","reportPath":"unit.xml"},
            {"name":"browser","provider":"junit","label":"Playwright","reportPath":"browser.xml"}
        ]}]);
        let jobs = discover(&manifests, None, false)?;
        assert_eq!(jobs.len(), 2);
        assert_eq!(jobs[0].collector.report_path.as_deref(), Some("unit.xml"));
        assert_eq!(
            jobs[1].collector.report_path.as_deref(),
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
            "collectors": [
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
