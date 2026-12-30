//! Materialize one typed Forge task inside a disposable `BoxLite` workspace.
#[cfg(any(feature = "boxlite", test))]
mod files;
#[cfg(feature = "boxlite")]
mod guest;

use super::workflow::Project;
use crate::args::{FlowArgs, GenerateCommonArgs};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Default Debian image with mise installed.
const DEFAULT_IMAGE: &str = "ghcr.io/jdx/mise:2026.10.4-debian";

/// Resolve the same guest source for plan inspection and execution.
enum GuestSource {
    /// Operator-provided OCI layout.
    Layout(PathBuf),
    /// Registry reference from an override, the flow, or the default.
    Image(String),
}

/// A file declared at the guest boundary.
#[derive(Deserialize, Serialize)]
struct File {
    /// Relative path preserved between host and guest.
    path: String,
    /// Integration type or an opaque file.
    format: String,
}

/// A single task with its complete mise definition.
#[derive(Deserialize)]
pub(super) struct Plan {
    /// Public name selected by the CLI.
    identifier: String,
    /// Named task declared in the Forge.
    task: String,
    /// Serialized Forge consumed by the same renderer as export.
    forge: Value,
    /// Optional OCI reference for this task.
    image: Option<String>,
    /// Source files from the manifest directory.
    inputs: Vec<File>,
    /// Files retained on success.
    outputs: Vec<File>,
    /// Integration identifiers bound to this plan.
    pub(super) collectors: Vec<String>,
}

/// Decode optional local plans from the adapter.
pub(super) fn plans(envelope: &Value) -> Result<Vec<Plan>, String> {
    let Some(value) = envelope.get("flows") else {
        return Ok(Vec::new());
    };
    serde_json::from_value(value.clone()).map_err(|e| format!("Invalid Flow declarations: {e}"))
}

impl Plan {
    /// Operator settings take precedence over the manifest.
    fn source(&self) -> GuestSource {
        if let Some(path) = std::env::var_os("SCRYR_BOXLITE_LAYOUT") {
            return GuestSource::Layout(path.into());
        }
        GuestSource::Image(
            std::env::var("SCRYR_BOXLITE_IMAGE")
                .unwrap_or_else(|_| self.image.as_deref().unwrap_or(DEFAULT_IMAGE).to_owned()),
        )
    }

    /// Validate guest selectors even when the project supplies its own adapter.
    fn mise(&self) -> Result<String, String> {
        if self.task.is_empty()
            || self.task.starts_with('-')
            || self.forge["tasks"].get(&self.task).is_none()
            || self.outputs.is_empty()
            || self.forge["raw"].get("tasks").is_some()
        {
            return Err("Invalid Forge task or missing outputs".into());
        }
        let envelope = serde_json::json!({"forges":[self.forge]});
        Ok(crystal_core::generation::render_mise_toml(
            &envelope.to_string(),
            None,
        )?)
    }

    /// Keep planning available in lightweight CLI builds.
    #[cfg(not(feature = "boxlite"))]
    pub(super) fn execute(
        &self,
        _entrypoint: &Path,
        _common: &GenerateCommonArgs,
    ) -> std::future::Ready<Result<PathBuf, String>> {
        std::future::ready(Err(format!(
            "Flow {} requires a scryr build with --features boxlite",
            self.identifier
        )))
    }

    /// Snapshot inputs before mounting a separate copy, then publish one complete run.
    #[cfg(feature = "boxlite")]
    pub(super) async fn execute(
        &self,
        entrypoint: &Path,
        common: &GenerateCommonArgs,
    ) -> Result<PathBuf, String> {
        let root = entrypoint.parent().ok_or("Missing manifest directory")?;
        let runs = crate::scryr_dir::resolve_scryr_dir(common.scryr_dir.as_deref())?.join("flows");
        let snapshot = tempfile::tempdir().map_err(|e| e.to_string())?;
        let workspace = tempfile::tempdir().map_err(|e| e.to_string())?;
        let inputs: Vec<_> = self.inputs.iter().map(|file| file.path.clone()).collect();
        let outputs: Vec<_> = self.outputs.iter().map(|file| file.path.clone()).collect();
        files::stage(root, snapshot.path(), &inputs)?;
        files::stage(snapshot.path(), workspace.path(), &inputs)?;
        let config = self.mise()?;
        std::fs::write(workspace.path().join("mise.toml"), config).map_err(|e| e.to_string())?;
        let needs_node = self.forge["tools"].get("node").is_some()
            || self.forge["tasks"][&self.task]["tools"]
                .get("node")
                .is_some();
        guest::run(workspace.path(), &self.task, needs_node, self.source()).await?;
        files::stage(workspace.path(), snapshot.path(), &outputs)?;
        let saved = files::save(snapshot.path(), &runs, &[inputs, outputs].concat())?;
        let saved = saved.canonicalize().map_err(|e| e.to_string())?;
        eprintln!("Saved Flow {} to {}", self.identifier, saved.display());
        Ok(saved)
    }
}

/// Resolve a standalone Flow or a reusable collector preset by identifier.
pub(super) async fn run(args: FlowArgs) -> Result<(), String> {
    let project = Project::new(args.common.clone())?;
    let envelope: Value = serde_json::from_str(&project.json()?).map_err(|e| e.to_string())?;
    let plan = plans(&envelope)?
        .into_iter()
        .find(|item| item.identifier == args.name)
        .ok_or_else(|| format!("Unknown Flow: {}", args.name))?;
    if args.plan {
        let mut description = serde_json::json!({
            "identifier": plan.identifier,
            "task": plan.task,
            "inputs": plan.inputs,
            "outputs": plan.outputs,
            "collectors": plan.collectors,
            "mise": plan.mise()?,
        });
        match plan.source() {
            GuestSource::Layout(path) => description["layout"] = serde_json::json!(path),
            GuestSource::Image(image) => description["image"] = Value::String(image),
        }
        println!("{description}");
    } else {
        println!(
            "{}",
            plan.execute(&project.file, &args.common).await?.display()
        );
    }
    Ok(())
}
