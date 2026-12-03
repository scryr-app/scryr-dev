//! Shared report file access and runner metadata.

use crystal_core::reports::{Report, ReportData};
use std::{
    fs::{self, File},
    io::Read,
    path::{Component, Path},
    time::SystemTime,
};

/// Maximum input size accepted by local report collection.
const MAX_REPORT_BYTES: u64 = 20_000_000;

/// Read one complete regular file contained by the entrypoint directory.
pub(super) fn read(
    path: &str,
    directory: &Path,
    label: &str,
) -> Result<(String, SystemTime), String> {
    let relative = Path::new(path);
    let drive_prefix =
        path.as_bytes().get(1) == Some(&b':') && path.as_bytes()[0].is_ascii_alphabetic();
    if path.contains(['\\', '\0'])
        || drive_prefix
        || !relative
            .components()
            .any(|c| matches!(c, Component::Normal(_)))
        || relative
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err(format!(
            "{label} reportPath must be relative to the manifest entrypoint"
        ));
    }
    let candidate = directory.join(relative);
    let read = || -> Result<_, String> {
        let resolved = candidate.canonicalize().map_err(|e| e.to_string())?;
        if !resolved.starts_with(directory)
            || !fs::metadata(&resolved)
                .map_err(|e| e.to_string())?
                .is_file()
        {
            return Err(format!(
                "{label} report must be a regular file inside the manifest directory"
            ));
        }
        let file = File::open(resolved).map_err(|e| e.to_string())?;
        let before = file.metadata().map_err(|e| e.to_string())?;
        let modified = before.modified().map_err(|e| e.to_string())?;
        let mut contents = String::new();
        let mut reader = file.take(MAX_REPORT_BYTES + 1);
        reader
            .read_to_string(&mut contents)
            .map_err(|e| e.to_string())?;
        if contents.len() as u64 > MAX_REPORT_BYTES {
            return Err(format!("{label} report exceeds 20 MB"));
        }
        let after = reader.get_ref().metadata().map_err(|e| e.to_string())?;
        if after.len() != before.len() || after.modified().map_err(|e| e.to_string())? != modified {
            return Err(format!(
                "{label} report changed during collection; retry after it is ready"
            ));
        }
        Ok((contents, modified))
    };
    read().map_err(|error| format!("{}: {error}", candidate.display()))
}

/// Construct a report link using the current GitHub Actions run context.
pub(super) fn github_run_url(id: &str) -> Option<String> {
    let server = std::env::var("GITHUB_SERVER_URL").ok()?;
    let repo = std::env::var("GITHUB_REPOSITORY").ok()?;
    Some(format!(
        "{}/{repo}/actions/runs/{id}",
        server.trim_end_matches('/')
    ))
}

/// Resolve the GitHub Actions run attempt, or one for local collection.
pub(super) fn github_run_attempt() -> Result<u32, String> {
    Ok(std::env::var("GITHUB_RUN_ATTEMPT")
        .ok()
        .map(|value| {
            value
                .parse()
                .map_err(|_| "GITHUB_RUN_ATTEMPT must be a positive integer")
        })
        .transpose()?
        .unwrap_or(1))
}

/// Combine a normalized observation with the current runner's metadata.
pub(super) fn report(
    source: &str,
    scope: &str,
    commit_sha: Option<String>,
    observed_at: SystemTime,
    data: ReportData,
) -> Result<Report, String> {
    let local_run_id = observed_at
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|_| "Report observation time precedes the Unix epoch")?;
    let run_id = std::env::var("GITHUB_RUN_ID").ok();
    let report_url = run_id.as_deref().and_then(github_run_url);
    let report = Report {
        schema_version: 1,
        source: source.into(),
        scope: scope.into(),
        run_id: run_id.unwrap_or_else(|| format!("local:{}", local_run_id.as_nanos())),
        attempt: github_run_attempt()?,
        commit_sha,
        branch: std::env::var("GITHUB_REF_NAME").ok(),
        observed_at: observed_at.into(),
        report_url,
        data,
    };
    report.validate()?;
    Ok(report)
}
