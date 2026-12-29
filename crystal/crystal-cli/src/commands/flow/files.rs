//! Move only declared files across the disposable guest workspace boundary.
use std::{
    fs::{self, File},
    io,
    path::{Component, Path, PathBuf},
};

/// Copy regular files into a fresh private directory before boot or after guest shutdown.
pub(super) fn stage(root: &Path, workspace: &Path, inputs: &[String]) -> Result<(), String> {
    for name in inputs {
        copy_file(root, workspace, name).map_err(|error| format!("Flow file {name:?}: {error}"))?;
    }
    Ok(())
}

/// Check each component because a regular file can sit behind a symlinked directory.
fn copy_file(root: &Path, workspace: &Path, name: &str) -> io::Result<()> {
    if name.contains(['\\', ':']) || name.split('/').any(|part| matches!(part, "" | "." | "..")) {
        return Err(io::Error::other("expected a relative file path"));
    }
    let mut source = root.to_owned();
    let mut target = workspace.to_owned();
    let mut parts = Path::new(name).components().peekable();
    while let Some(part) = parts.next() {
        let Component::Normal(segment) = part else {
            return Err(io::Error::other("expected a relative file path"));
        };
        source.push(segment);
        target.push(segment);
        let metadata = source.symlink_metadata()?;
        if parts.peek().is_none() {
            if !metadata.is_file() {
                return Err(io::Error::other("expected a regular file"));
            }
        } else {
            if !metadata.is_dir() {
                return Err(io::Error::other("expected a directory without symlinks"));
            }
            if let Err(error) = fs::create_dir(&target)
                && (error.kind() != io::ErrorKind::AlreadyExists
                    || !target.symlink_metadata()?.is_dir())
            {
                return Err(error);
            }
        }
    }
    let mut input = File::open(source)?;
    let mut output = File::create_new(target)?;
    io::copy(&mut input, &mut output)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Keep scripts executable without inheriting guest privilege bits.
        if input.metadata()?.permissions().mode() & 0o111 != 0 {
            output.set_permissions(fs::Permissions::from_mode(0o700))?;
        }
    }
    Ok(())
}

/// Publish all declared outputs together. Failed attempts drop their staging directory.
pub(super) fn save(workspace: &Path, runs: &Path, outputs: &[String]) -> Result<PathBuf, String> {
    fs::create_dir_all(runs).map_err(|error| format!("Creating flow runs: {error}"))?;
    let pending =
        tempfile::tempdir_in(runs).map_err(|error| format!("Staging flow outputs: {error}"))?;
    stage(workspace, pending.path(), outputs)?;
    let saved = runs.join(format!("run-{:032x}", rand::random::<u128>()));
    fs::rename(pending.path(), &saved).map_err(|error| format!("Saving flow outputs: {error}"))?;
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::{save, stage};
    use std::fs;

    #[test]
    fn saves_only_declared_files_and_keeps_previous_runs() -> Result<(), Box<dyn std::error::Error>>
    {
        let root = tempfile::tempdir()?;
        let runs = root.path().join("runs");
        let files = ["reports/test.xml".to_owned()];
        fs::create_dir(root.path().join("reports"))?;
        fs::write(root.path().join("extra"), "private")?;
        let report = root.path().join(&files[0]);
        fs::write(&report, "first")?;
        let first = save(root.path(), &runs, &files)?;
        fs::write(report, "second")?;
        let second = save(root.path(), &runs, &files)?;
        assert_eq!(fs::read_to_string(first.join(&files[0]))?, "first");
        assert_eq!(fs::read_to_string(second.join(&files[0]))?, "second");
        assert!(!first.join("extra").exists());
        Ok(())
    }

    #[test]
    fn invalid_or_missing_files_never_publish_partial_runs() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let runs = root.path().join("runs");
        fs::write(root.path().join("valid"), "ok")?;
        for name in [
            "../valid",
            "/valid",
            "a/../valid",
            "missing",
            "runs",
            "valid",
        ] {
            assert!(save(root.path(), &runs, &["valid".into(), name.into()]).is_err());
            assert_eq!(fs::read_dir(&runs)?.count(), 0);
        }
        Ok(())
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_files_and_directories() -> std::io::Result<()> {
        use std::os::unix::fs::symlink;
        let root = tempfile::tempdir()?;
        let workspace = tempfile::tempdir()?;
        fs::write(root.path().join("file"), "private")?;
        symlink("file", root.path().join("link"))?;
        symlink(".", root.path().join("dir"))?;
        for name in ["link", "dir/file"] {
            assert!(stage(root.path(), workspace.path(), &[name.into()]).is_err());
        }
        Ok(())
    }
}
