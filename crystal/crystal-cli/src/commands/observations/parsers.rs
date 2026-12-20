//! Strict parsers for common CI artifact formats.
use crystal_core::reports::{ReportData, VerificationCase};
use std::{
    cell::OnceCell,
    collections::{BTreeMap, HashMap},
    path::{Component, Path, PathBuf},
    process::Command,
};

/// Git hooks export paths to the caller's repository and staging index.
/// Always use the checkout selected for the report, including in temporary fixtures.
fn checkout_git(root: &Path) -> Command {
    let mut git = Command::new("git");
    git.current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_COMMON_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE");
    git
}

/// Resolve runner paths against the checkout without publishing absolute paths.
struct TestSourcePaths {
    root: PathBuf,
    report_dir: PathBuf,
    tracked: OnceCell<Vec<PathBuf>>,
}

impl TestSourcePaths {
    /// Prefer the report's checkout, then the caller's checkout for downloaded reports.
    fn new(report_path: &Path) -> Option<Self> {
        let report_dir = report_path.canonicalize().ok()?.parent()?.to_path_buf();
        let current_dir = std::env::current_dir().ok();
        let root = report_dir
            .ancestors()
            .chain(current_dir.as_deref().into_iter().flat_map(Path::ancestors))
            .find(|directory| directory.join(".git").exists())?
            .to_path_buf();
        Some(Self {
            root,
            report_dir,
            tracked: OnceCell::new(),
        })
    }

    /// Keep only existing files inside this repository, including through symlinks.
    fn repository_path(&self, path: &Path) -> Option<String> {
        let path = path.canonicalize().ok()?;
        let relative = path.strip_prefix(&self.root).ok()?;
        path.is_file()
            .then(|| relative.to_str().map(|path| path.replace('\\', "/")))
            .flatten()
            .filter(|path| path.len() <= 4096 && !path.contains([':', '\r', '\n']))
    }

    /// Resolve either a project-relative path or an unambiguous tracked path suffix.
    fn find(&self, path: &str) -> Option<String> {
        let path = path.replace('\\', "/");
        let path = Path::new(&path);
        if path.is_absolute() {
            return self.repository_path(path);
        }
        if path.as_os_str().is_empty()
            || path
                .components()
                .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
        {
            return None;
        }
        let direct = self
            .report_dir
            .ancestors()
            .take_while(|directory| directory.starts_with(&self.root))
            .chain(std::iter::once(self.root.as_path()))
            .find_map(|directory| self.repository_path(&directory.join(path)));
        direct.or_else(|| {
            let tracked = self.tracked.get_or_init(|| {
                checkout_git(&self.root)
                    .args(["ls-files", "-z"])
                    .output()
                    .ok()
                    .filter(|output| output.status.success())
                    .map_or_else(Vec::new, |output| {
                        output
                            .stdout
                            .split(|byte| *byte == 0)
                            .filter_map(|bytes| std::str::from_utf8(bytes).ok())
                            .map(PathBuf::from)
                            .collect()
                    })
            });
            let mut matches = tracked.iter().filter(|file| file.ends_with(path));
            let only = matches.next()?;
            if matches.next().is_some() {
                return None;
            }
            self.repository_path(&self.root.join(only))
        })
    }

    /// Prefer an explicit `JUnit` file. Some runners encode it in the class or suite.
    fn resolve(&self, file: Option<&str>, class: &str, suite: &str) -> Option<String> {
        if let Some(file) = file.filter(|file| !file.is_empty()) {
            return self.find(file);
        }
        self.find(class).or_else(|| self.find(suite)).or_else(|| {
            // Pytest reports module names, optionally followed by a test class.
            let mut module = class;
            loop {
                let candidate = format!("{}.py", module.replace('.', "/"));
                if let Some(path) = self.find(&candidate) {
                    return Some(path);
                }
                (module, _) = module.rsplit_once('.')?;
            }
        })
    }
}

/// Keep a few bounded lines of per-test evidence, prioritizing failure reasons.
fn test_output(case: roxmltree::Node<'_, '_>) -> Option<String> {
    let mut lines = Vec::new();
    for tag in ["error", "failure", "skipped", "system-out", "system-err"] {
        for node in case.children().filter(|node| node.has_tag_name(tag)) {
            let text = node
                .descendants()
                .filter_map(|child| child.is_text().then(|| child.text()).flatten())
                .collect::<String>();
            for part in [node.attribute("message").unwrap_or_default(), text.as_str()] {
                for line in part.lines().map(str::trim).filter(|line| !line.is_empty()) {
                    // Pytest emits these headings even when no output was captured.
                    if line.starts_with("---")
                        && line.ends_with("---")
                        && matches!(
                            line.trim_matches('-').trim(),
                            "Captured Log" | "Captured Out" | "Captured Err"
                        )
                    {
                        continue;
                    }
                    let line: String = line.chars().take(500).collect();
                    if lines.last() != Some(&line) {
                        lines.push(line);
                    }
                    if lines.len() == 3 {
                        return Some(lines.join("\n"));
                    }
                }
            }
        }
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

pub(crate) fn tests<'a>(
    files: impl IntoIterator<Item = (Option<&'a Path>, &'a str)>,
    format: &str,
) -> Result<ReportData, String> {
    if format != "junit" {
        return Err("supported test format: junit".into());
    }
    let (mut passing, mut failing, mut errors, mut skipped, mut duration) = (0, 0, 0, 0, 0.0);
    let mut identities = std::collections::HashSet::new();
    let mut cases = Vec::new();
    for (path, file) in files {
        let doc = roxmltree::Document::parse(file).map_err(|e| e.to_string())?;
        let paths = path.and_then(TestSourcePaths::new);
        let mut source_paths = HashMap::new();
        if !matches!(
            doc.root_element().tag_name().name(),
            "testsuites" | "testsuite"
        ) {
            return Err("expected JUnit testsuite(s)".into());
        }
        let mut count = 0;
        for case in doc.descendants().filter(|n| n.has_tag_name("testcase")) {
            let parent = case.ancestors().find(|n| n.has_tag_name("testsuite"));
            let suite_name = parent.and_then(|n| n.attribute("name")).unwrap_or("");
            let class = case.attribute("classname").unwrap_or("");
            let name = case.attribute("name").filter(|name| !name.is_empty());
            if let Some(name) = name {
                let identity = (suite_name.to_owned(), class.to_owned(), name.to_owned());
                if !identities.insert(identity) {
                    return Err(
                        "duplicate testcase identity; report overlapping shards separately".into(),
                    );
                }
            }
            count += 1;
            let status = if case.children().any(|n| n.has_tag_name("error")) {
                errors += 1;
                "error"
            } else if case.children().any(|n| n.has_tag_name("failure")) {
                failing += 1;
                "failed"
            } else if case.children().any(|n| n.has_tag_name("skipped")) {
                skipped += 1;
                "skipped"
            } else {
                passing += 1;
                "passed"
            };
            let duration_seconds = case
                .attribute("time")
                .map(str::parse::<f64>)
                .transpose()
                .map_err(|_| "invalid testcase duration")?;
            if duration_seconds.is_some_and(|seconds| !seconds.is_finite() || seconds < 0.0) {
                return Err("invalid testcase duration".into());
            }
            duration += duration_seconds.unwrap_or_default();
            let suite = [class, suite_name]
                .into_iter()
                .find(|s| !s.is_empty())
                .unwrap_or("Test suite");
            let source_path = paths.as_ref().and_then(|paths| {
                let file = case.attribute("file");
                source_paths
                    .entry((file, class, suite_name))
                    .or_insert_with(|| paths.resolve(file, class, suite_name))
                    .clone()
            });
            cases.push(VerificationCase {
                name: name.unwrap_or("Unnamed test").into(),
                suite: suite.into(),
                source_path,
                status: status.into(),
                duration_seconds,
                output: test_output(case),
            });
        }
        if count == 0
            && doc
                .descendants()
                .any(|n| n.attribute("tests").is_some_and(|s| s != "0"))
        {
            return Err("JUnit summary has tests but no testcase details".into());
        }
    }
    Ok(ReportData::Tests {
        passing,
        failing,
        errors,
        skipped,
        duration,
        cases,
    })
}

pub(super) fn coverage(files: &[String], format: &str) -> Result<ReportData, String> {
    // Deduplicate overlapping source lines instead of averaging file percentages.
    let mut lines: BTreeMap<(String, u64), bool> = BTreeMap::new();
    for file in files {
        match format {
            "cobertura" => {
                let doc = roxmltree::Document::parse(file).map_err(|e| e.to_string())?;
                if !doc.root_element().has_tag_name("coverage") {
                    return Err("expected Cobertura coverage".into());
                }
                for class in doc.descendants().filter(|n| n.has_tag_name("class")) {
                    let path = class
                        .attribute("filename")
                        .ok_or("coverage class missing filename")?;
                    for line in class
                        .children()
                        .filter(|n| n.has_tag_name("lines"))
                        .flat_map(|n| n.children())
                        .filter(|n| n.has_tag_name("line"))
                    {
                        let number = line
                            .attribute("number")
                            .ok_or("missing line number")?
                            .parse()
                            .map_err(|_| "invalid line number")?;
                        let hits: u64 = line
                            .attribute("hits")
                            .ok_or("missing hits")?
                            .parse()
                            .map_err(|_| "invalid hits")?;
                        *lines.entry((path.into(), number)).or_default() |= hits > 0;
                    }
                }
                if !doc.descendants().any(|node| node.has_tag_name("line"))
                    && doc
                        .root_element()
                        .attribute("lines-valid")
                        .is_some_and(|v| v != "0")
                {
                    return Err("coverage summary requires line details".into());
                }
            }
            "lcov" => {
                let mut path = None;
                for line in file.lines() {
                    if let Some(p) = line.strip_prefix("SF:") {
                        path = Some(p.to_owned());
                    } else if line == "end_of_record" {
                        path = None;
                    } else if let Some(data) = line.strip_prefix("DA:") {
                        let mut parts = data.split(',');
                        let n = parts
                            .next()
                            .ok_or("missing LCOV line")?
                            .parse()
                            .map_err(|_| "invalid LCOV line")?;
                        let hits: u64 = parts
                            .next()
                            .ok_or("missing LCOV count")?
                            .parse()
                            .map_err(|_| "invalid LCOV count")?;
                        *lines
                            .entry((path.clone().ok_or("DA before SF")?, n))
                            .or_default() |= hits > 0;
                    }
                }
                if !file.lines().any(|l| l.starts_with("SF:")) {
                    return Err("expected LCOV source records".into());
                }
            }
            _ => return Err("supported coverage formats: cobertura, lcov".into()),
        }
    }
    Ok(ReportData::Coverage {
        covered: lines.values().filter(|hit| **hit).count() as u64,
        total: lines.len() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nested_junit_counts_cases_once() -> Result<(), String> {
        let xml = r#"<testsuites tests="4"><testsuite tests="4"><testcase time="1"/><testcase><failure/></testcase><testcase><error/></testcase><testcase><skipped/></testcase></testsuite></testsuites>"#;
        let ReportData::Tests {
            passing,
            failing,
            errors,
            skipped,
            duration,
            cases,
        } = super::tests([(None, xml)], "junit")?
        else {
            return Err("wrong type".into());
        };
        assert_eq!((passing, failing, errors, skipped), (1, 1, 1, 1));
        assert!((duration - 1.0).abs() < f64::EPSILON);
        assert_eq!(
            cases
                .iter()
                .map(|case| case.status.as_str())
                .collect::<Vec<_>>(),
            ["passed", "failed", "error", "skipped"]
        );
        assert_eq!(cases[0].duration_seconds, Some(1.0));
        assert_eq!(cases[1].duration_seconds, None);
        assert!(super::tests([(None, "<testsuite tests=\"2\"/>")], "junit").is_err());
        assert!(
            super::tests(
                [(None, "<testsuite><testcase time=\"NaN\"/></testsuite>")],
                "junit"
            )
            .is_err()
        );
        Ok(())
    }
    #[test]
    fn junit_preserves_bounded_result_excerpts() -> Result<(), String> {
        let xml = r#"<testsuite><testcase name="failed"><system-out>later log</system-out><failure message="Expected 200">Expected 200
Actual 500
at tests/api.rs:42
more trace</failure></testcase><testcase name="passed"><system-out><![CDATA[----- Captured Log -----
----- Captured Out -----
request complete
response ok
----- Captured Err -----]]></system-out></testcase><testcase name="skipped"><skipped message="Not available on this platform">Requires Linux</skipped></testcase><testcase name="empty"/><testcase name="error"><error message="Connection refused"/><system-err>localhost:8080</system-err></testcase></testsuite>"#;
        let ReportData::Tests { cases, .. } = super::tests([(None, xml)], "junit")? else {
            return Err("wrong type".into());
        };
        assert_eq!(
            cases[0].output.as_deref(),
            Some("Expected 200\nActual 500\nat tests/api.rs:42")
        );
        assert_eq!(
            cases[1].output.as_deref(),
            Some("request complete\nresponse ok")
        );
        assert_eq!(
            cases[2].output.as_deref(),
            Some("Not available on this platform\nRequires Linux")
        );
        assert_eq!(cases[3].output, None);
        assert_eq!(
            cases[4].output.as_deref(),
            Some("Connection refused\nlocalhost:8080")
        );
        let legacy: VerificationCase = serde_json::from_str(
            r#"{"name":"old","suite":"tests","status":"passed","durationSeconds":null}"#,
        )
        .map_err(|error| error.to_string())?;
        assert_eq!(legacy.output, None);
        assert_eq!(legacy.source_path, None);
        let long_xml = format!(
            "<testsuite><testcase><failure>{}</failure></testcase></testsuite>",
            "é".repeat(600)
        );
        let ReportData::Tests { cases, .. } = super::tests([(None, long_xml.as_str())], "junit")?
        else {
            return Err("wrong type".into());
        };
        assert_eq!(
            cases[0]
                .output
                .as_ref()
                .map(|output| output.chars().count()),
            Some(500)
        );
        Ok(())
    }

    #[test]
    fn junit_keeps_repository_paths_and_omits_paths_outside_the_checkout() -> Result<(), String> {
        let temp = tempfile::tempdir().map_err(|error| error.to_string())?;
        let run_git = |args: &[&str]| -> Result<(), String> {
            let output = checkout_git(temp.path())
                .args(args)
                .output()
                .map_err(|error| error.to_string())?;
            if !output.status.success() {
                return Err(String::from_utf8_lossy(&output.stderr).into());
            }
            Ok(())
        };
        for path in [
            "web/e2e/storefront.spec.ts",
            "web/tests/checkout.ts",
            "web/tests/test_checkout.py",
            "web/test-results/junit.xml",
        ] {
            let path = temp.path().join(path);
            let parent = path.parent().ok_or("missing test parent")?;
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            std::fs::write(path, "").map_err(|error| error.to_string())?;
        }
        run_git(&["init"])?;
        run_git(&["add", "web"])?;
        let report = temp.path().join("web/test-results/junit.xml");
        let xml = r#"<testsuite>
            <testcase name="explicit" file="web/tests/checkout.ts"/>
            <testcase name="relative" classname="tests/checkout.ts"/>
            <testcase name="pytest" classname="tests.test_checkout.TestCheckout"/>
            <testcase name="playwright" classname="storefront.spec.ts"/>
            <testcase name="escape" file="../../../outside.ts"/>
            <testcase name="private" file="/some/other/checkout/test.ts"/>
            <testcase name="no file" classname="Unknown"/>
        </testsuite>"#;
        let ReportData::Tests { cases, .. } =
            super::tests([(Some(report.as_path()), xml)], "junit")?
        else {
            return Err("wrong type".into());
        };
        assert_eq!(
            cases
                .iter()
                .map(|case| case.source_path.as_deref())
                .collect::<Vec<_>>(),
            [
                Some("web/tests/checkout.ts"),
                Some("web/tests/checkout.ts"),
                Some("web/tests/test_checkout.py"),
                Some("web/e2e/storefront.spec.ts"),
                None,
                None,
                None,
            ]
        );
        Ok(())
    }

    #[test]
    fn coverage_merges_lines_without_averaging() -> Result<(), String> {
        let ReportData::Coverage { covered, total } = coverage(
            &[
                "SF:a.py\nDA:1,0\nDA:2,1\nend_of_record".into(),
                "SF:a.py\nDA:1,1\nend_of_record".into(),
            ],
            "lcov",
        )?
        else {
            return Err("wrong type".into());
        };
        assert_eq!((covered, total), (2, 2));
        assert!(coverage(&["not a report".into()], "lcov").is_err());
        let ReportData::Coverage{covered,total}=coverage(&[r#"<coverage><packages><package><classes><class filename="a.py"><lines><line number="1" hits="0"/><line number="2" hits="2"/></lines></class></classes></package></packages></coverage>"#.into()],"cobertura")? else {return Err("wrong type".into())};
        assert_eq!((covered, total), (1, 2));
        Ok(())
    }
}
