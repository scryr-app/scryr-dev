//! Materialize one Python Flow inside a disposable `BoxLite` workspace.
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

/// Guest-only source file, reserved alongside the generated mise configuration.
const SCRIPT_PATH: &str = ".scryr-task.py";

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

/// A Python function, its file contract and its guest toolchain.
#[derive(Deserialize)]
pub(super) struct Plan {
    /// Public name selected by the CLI.
    identifier: String,
    /// Python function name for inspection and diagnostics.
    task: String,
    /// Self-contained Python program emitted by the SDK.
    script: String,
    /// Serialized Forge consumed by the same renderer as export.
    forge: Value,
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
        GuestSource::Image(std::env::var("SCRYR_BOXLITE_IMAGE").unwrap_or_else(|_| {
            self.forge["image"]
                .as_str()
                .unwrap_or(DEFAULT_IMAGE)
                .to_owned()
        }))
    }

    /// Prepare a guest-only Python runtime without modifying the exported Forge.
    fn mise(&self) -> Result<String, String> {
        if self.task.trim().is_empty() || self.script.trim().is_empty() || self.outputs.is_empty() {
            return Err("A Flow requires a Python function and at least one output".into());
        }
        for file in self.inputs.iter().chain(&self.outputs) {
            let root = file.path.split('/').next().unwrap_or_default();
            if root.eq_ignore_ascii_case(SCRIPT_PATH) || root.eq_ignore_ascii_case("mise.toml") {
                return Err(format!("Reserved Flow path: {}", file.path));
            }
        }
        let mut forge = self.forge.clone();
        let config = forge.as_object_mut().ok_or("Expected a Flow Forge")?;
        for section in [
            config.get("tasks"),
            config.get("raw").and_then(|raw| raw.get("tasks")),
        ]
        .into_iter()
        .flatten()
        {
            if !section.as_object().is_some_and(serde_json::Map::is_empty) {
                return Err("Declare the task on the Flow instead of the Forge".into());
            }
        }
        let tools = config
            .entry("tools")
            .or_insert_with(|| serde_json::json!({}))
            .as_object_mut()
            .ok_or("Expected a Forge tools table")?;
        tools
            .entry("python")
            .or_insert_with(|| Value::String("3.14".into()));
        let envelope = serde_json::json!({"forges":[forge]});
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
        std::fs::write(workspace.path().join(SCRIPT_PATH), &self.script)
            .map_err(|e| e.to_string())?;
        let needs_node = self.forge["tools"].get("node").is_some();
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
            "script": plan.script,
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

#[cfg(test)]
mod tests {
    use super::Plan;
    use serde_json::json;

    #[test]
    fn flow_keeps_python_pin_and_rejects_legacy_tasks_and_script_collisions() -> Result<(), String>
    {
        let mut plan: Plan = serde_json::from_value(json!({
            "identifier": "build",
            "task": "build",
            "script": "def build(): pass",
            "forge": {"tools": {"python": "3.13"}},
            "inputs": [],
            "outputs": [{"path": "result.txt", "format": "file"}],
            "collectors": []
        }))
        .map_err(|error| error.to_string())?;
        assert!(plan.mise()?.contains(r#"python = "3.13""#));
        plan.forge = json!({"tasks": {"build": "touch result.txt"}});
        assert!(plan.mise().is_err());
        plan.forge = json!({"raw": {"tasks": {"build": "touch result.txt"}}});
        assert!(plan.mise().is_err());
        plan.forge = json!({});
        assert!(plan.mise()?.contains(r#"python = "3.14""#));
        plan.outputs[0].path = ".SCRYR-task.py".into();
        assert!(plan.mise().is_err());
        Ok(())
    }
}
