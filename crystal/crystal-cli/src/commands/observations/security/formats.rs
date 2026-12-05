//! Normalize security findings without inventing package or version data.
use super::{finding, items, severity, text};
use crystal_core::reports::{SecurityFinding, SecuritySeverity};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(super) fn parse(
    format: &str,
    document: &Value,
    content: &str,
) -> Result<Vec<SecurityFinding>, String> {
    match format {
        "sarif" => sarif(document),
        "cyclonedx" if document["bomFormat"] == "CycloneDX" => {
            if document.get("vulnerabilities").is_none() {
                scan_inventory(content)
            } else {
                cyclonedx(document)
            }
        }
        "spdx"
            if text(&document["spdxVersion"])
                .is_some_and(|version| matches!(version, "SPDX-2.2" | "SPDX-2.3")) =>
        {
            scan_inventory(content)
        }
        "spdx" => spdx(document),
        _ => Err(format!(
            "Unsupported or invalid {format} vulnerability report"
        )),
    }
}

fn sarif(document: &Value) -> Result<Vec<SecurityFinding>, String> {
    if document["version"] != "2.1.0" {
        return Err("Expected a SARIF 2.1.0 report".into());
    }
    let runs = document["runs"]
        .as_array()
        .ok_or("SARIF runs must be an array")?;
    if runs.is_empty() {
        return Err("SARIF document has no analysis runs".into());
    }
    let mut findings = Vec::new();
    for run in runs {
        if items(&run["invocations"])
            .iter()
            .any(|invocation| invocation["executionSuccessful"] == false)
        {
            return Err("SARIF contains a failed analysis run".into());
        }
        let driver = &run["tool"]["driver"];
        let tool = text(&driver["name"]).ok_or("SARIF run has no tool name")?;
        if run
            .get("results")
            .is_some_and(|results| !results.is_array() && !results.is_null())
        {
            return Err("SARIF results must be an array".into());
        }
        for result in items(&run["results"]) {
            if matches!(
                text(&result["kind"]),
                Some("pass" | "notApplicable" | "informational" | "review")
            ) || result["baselineState"] == "absent"
                || items(&result["suppressions"])
                    .iter()
                    .any(|suppression| suppression["status"] == "accepted")
            {
                continue;
            }
            let rule = &result["rule"];
            let rules = items(&driver["rules"]);
            let descriptor = result["ruleIndex"]
                .as_u64()
                .or_else(|| rule["index"].as_u64())
                .and_then(|i| usize::try_from(i).ok())
                .and_then(|index| rules.get(index))
                .or_else(|| rules.iter().find(|entry| entry["id"] == result["ruleId"]))
                .unwrap_or(&Value::Null);
            let trivy = tool == "Trivy";
            if trivy
                && matches!(
                    text(&descriptor["name"]),
                    Some("Secret" | "Misconfiguration" | "License")
                )
            {
                continue;
            }
            let id = text(&result["ruleId"])
                .or_else(|| text(&rule["id"]))
                .or_else(|| text(&descriptor["id"]))
                .ok_or("SARIF result has no rule ID")?;
            let locations = items(&result["locations"]);
            for location in locations
                .iter()
                .chain((locations.is_empty()).then_some(&Value::Null))
            {
                let physical = &location["physicalLocation"];
                let artifact = &physical["artifactLocation"];
                let uri = text(&artifact["uri"]).or_else(|| {
                    let index = usize::try_from(artifact["index"].as_u64()?).ok()?;
                    text(&run["artifacts"].get(index)?["location"]["uri"])
                });
                let mut row = sarif_finding(id, uri.unwrap_or(tool), result, descriptor, trivy);
                if let Some(line) = physical["region"]["startLine"].as_u64() {
                    row.target = format!("{}:{line}", row.target);
                }
                findings.push(row);
            }
        }
    }
    Ok(findings)
}

fn sarif_finding(
    id: &str,
    location: &str,
    result: &Value,
    descriptor: &Value,
    trivy: bool,
) -> SecurityFinding {
    let mut row = finding(id, location);
    let properties = &result["properties"];
    let message = text(&result["message"]["text"]);
    let trivy_field = |prefix: &str| {
        trivy
            .then_some(message)
            .flatten()
            .and_then(|message| {
                message
                    .lines()
                    .find_map(|line| line.strip_prefix(prefix))
                    .map(str::trim)
            })
            .filter(|value| !value.is_empty())
    };
    row.package_name = text(&properties["packageName"])
        .or_else(|| trivy_field("Package:"))
        .unwrap_or_default()
        .into();
    row.installed_version = text(&properties["installedVersion"])
        .or_else(|| trivy_field("Installed Version:"))
        .unwrap_or_default()
        .into();
    row.fixed_version = text(&properties["fixedVersion"])
        .or_else(|| trivy_field("Fixed Version:"))
        .map(str::to_owned);
    row.message = (if trivy {
        text(&descriptor["shortDescription"]["text"])
    } else {
        message
    })
    .or_else(|| text(&descriptor["shortDescription"]["text"]))
    .map(str::to_owned);
    row.severity = severity(
        text(&properties["severity"])
            .or_else(|| trivy_field("Severity:"))
            .or_else(|| text(&result["level"]))
            .or_else(|| text(&descriptor["defaultConfiguration"]["level"]))
            .unwrap_or_default(),
    );
    row
}

fn cyclonedx(document: &Value) -> Result<Vec<SecurityFinding>, String> {
    let vulnerabilities = document["vulnerabilities"]
        .as_array()
        .ok_or("CycloneDX vulnerabilities must be an array")?;
    let mut components = HashMap::new();
    let mut pending: Vec<_> = items(&document["components"]).iter().collect();
    if document["metadata"]["component"].is_object() {
        pending.push(&document["metadata"]["component"]);
    }
    while let Some(component) = pending.pop() {
        if let Some(reference) = text(&component["bom-ref"]) {
            components.insert(reference, component);
        }
        pending.extend(items(&component["components"]));
    }
    let mut findings = Vec::new();
    for vulnerability in vulnerabilities {
        if matches!(
            text(&vulnerability["analysis"]["state"]),
            Some("not_affected" | "false_positive" | "resolved" | "resolved_with_pedigree")
        ) {
            continue;
        }
        let id = text(&vulnerability["id"]).ok_or("CycloneDX vulnerability has no ID")?;
        let rating = items(&vulnerability["ratings"])
            .iter()
            .filter_map(|rating| text(&rating["severity"]))
            .map(severity)
            .max()
            .unwrap_or(SecuritySeverity::Unknown);
        let affects = items(&vulnerability["affects"]);
        for affected in affects
            .iter()
            .chain(affects.is_empty().then_some(&Value::Null))
        {
            let reference = text(&affected["ref"]).unwrap_or("CycloneDX");
            let component = components.get(reference).copied().unwrap_or(&Value::Null);
            let versions = items(&affected["versions"]);
            if !versions.is_empty()
                && versions
                    .iter()
                    .all(|version| version["status"] == "unaffected")
            {
                continue;
            }
            let mut row = finding(id, reference);
            row.package_name = text(&component["name"]).unwrap_or_default().into();
            row.installed_version = text(&component["version"]).unwrap_or_default().into();
            row.affected_versions = join_versions(versions, "range");
            if row.installed_version.is_empty() {
                row.installed_version = join_versions(versions, "version").unwrap_or_default();
            }
            row.message = text(&vulnerability["description"])
                .or_else(|| text(&vulnerability["recommendation"]))
                .map(str::to_owned);
            row.severity = rating;
            findings.push(row);
        }
    }
    Ok(findings)
}

fn join_versions(versions: &[Value], field: &str) -> Option<String> {
    let values: Vec<_> = versions
        .iter()
        .filter(|v| v["status"] != "unaffected")
        .filter_map(|version| text(&version[field]))
        .collect();
    (!values.is_empty()).then(|| values.join(", "))
}

fn spdx_kind(element: &Value) -> &str {
    text(&element["type"])
        .unwrap_or_default()
        .rsplit(['/', ':', '_'])
        .next()
        .unwrap_or_default()
}

fn spdx(document: &Value) -> Result<Vec<SecurityFinding>, String> {
    let graph = document["@graph"]
        .as_array()
        .ok_or("Expected SPDX 3 Security JSON-LD or an SPDX 2.2/2.3 JSON SBOM")?;
    let elements: HashMap<_, _> = graph
        .iter()
        .filter_map(|node| {
            text(&node["spdxId"])
                .or_else(|| text(&node["@id"]))
                .map(|id| (id, node))
        })
        .collect();
    let mut ratings = HashMap::new();
    let mut pairs = HashSet::new();
    let mut excluded = HashSet::new();
    for relation in graph {
        let Some(from) = text(&relation["from"]) else {
            continue;
        };
        let kind = spdx_kind(relation);
        for to in items(&relation["to"]).iter().filter_map(text) {
            let component = text(&relation["security_assessedElement"]).unwrap_or(to);
            match (text(&relation["relationshipType"]), kind) {
                (Some("hasAssociatedVulnerability"), _) => {
                    pairs.insert((to, from));
                }
                (Some("affects"), _) => {
                    pairs.insert((from, component));
                }
                (
                    _,
                    "VexNotAffectedVulnAssessmentRelationship"
                    | "VexFixedVulnAssessmentRelationship"
                    | "VexUnderInvestigationVulnAssessmentRelationship",
                ) => {
                    excluded.insert((from, component));
                }
                (Some("hasAssessmentFor"), _) => {
                    if let Some(level) = text(&relation["security_severity"]) {
                        ratings
                            .entry((from, component))
                            .and_modify(|current| *current = severity(level).max(*current))
                            .or_insert_with(|| severity(level));
                    }
                }
                _ => {}
            }
        }
    }
    let has_security = graph.iter().any(|element| {
        spdx_kind(element) == "Vulnerability"
            || items(&element["profileConformance"])
                .iter()
                .any(|profile| matches!(text(profile), Some("security" | "Security")))
    });
    if !has_security {
        return Err("SPDX 3 document has no Security evidence".into());
    }
    pairs
        .difference(&excluded)
        .map(|&(vulnerability_id, component_id)| {
            let vulnerability = elements
                .get(vulnerability_id)
                .ok_or("SPDX relationship references a missing vulnerability")?;
            let component = elements
                .get(component_id)
                .ok_or("SPDX relationship references a missing component")?;
            let id = items(&vulnerability["externalIdentifier"])
                .iter()
                .find_map(|identifier| text(&identifier["identifier"]))
                .or_else(|| text(&vulnerability["name"]))
                .unwrap_or(vulnerability_id);
            let mut row = finding(id, component_id);
            row.package_name = text(&component["name"]).unwrap_or_default().into();
            row.installed_version = text(&component["software_packageVersion"])
                .or_else(|| text(&component["packageVersion"]))
                .unwrap_or_default()
                .into();
            row.message = text(&vulnerability["summary"])
                .or_else(|| text(&vulnerability["description"]))
                .map(str::to_owned);
            row.severity = ratings
                .get(&(vulnerability_id, component_id))
                .copied()
                .unwrap_or(SecuritySeverity::Unknown);
            Ok(row)
        })
        .collect()
}

/// Inventory-only reports must be scanned before they can be shown as vulnerability evidence.
fn scan_inventory(content: &str) -> Result<Vec<SecurityFinding>, String> {
    use std::{
        io::{Read, Write},
        process::{Command, Stdio},
        time::{Duration, Instant},
    };
    let mut input = tempfile::Builder::new()
        .suffix(".json")
        .tempfile()
        .map_err(|e| e.to_string())?;
    input
        .write_all(content.as_bytes())
        .map_err(|e| e.to_string())?;
    let output = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
    let mut child = Command::new("trivy")
        .args([
            "sbom",
            "--scanners",
            "vuln",
            "--format",
            "json",
            "--quiet",
            "--output",
        ])
        .arg(output.path())
        .arg(input.path())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .spawn()
        .map_err(|_| "Install Trivy to collect inventory-only SBOMs")?;
    let start = Instant::now();
    loop {
        if start.elapsed() > Duration::from_secs(120)
            || output
                .as_file()
                .metadata()
                .map_err(|e| e.to_string())?
                .len()
                > 20_000_000
        {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Trivy SBOM scan exceeded its time or output limit".into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err(format!("Trivy SBOM scan failed ({status})"));
            }
            let mut data = String::new();
            std::fs::File::open(output.path())
                .and_then(|file| file.take(20_000_001).read_to_string(&mut data))
                .map_err(|e| e.to_string())?;
            if data.len() > 20_000_000 {
                return Err("Trivy SBOM scan exceeded its output limit".into());
            }
            return super::super::trivy::TrivyReport::parse(&data)?.findings();
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn sarif_resolves_indexed_locations_and_excludes_suppressed_results() -> Result<(), String> {
        let rows = sarif(&json!({"version":"2.1.0","runs":[{
            "tool":{"driver":{"name":"scanner","rules":[{"id":"rule","defaultConfiguration":{"level":"error"}}]}},
            "artifacts":[{"location":{"uri":"src/code.rs"}}],
            "results":[
                {"ruleIndex":0,"locations":[{"physicalLocation":{"artifactLocation":{"index":0},"region":{"startLine":5}}}],"message":{"text":"Finding"}},
                {"ruleId":"excluded","suppressions":[{"kind":"external","status":"accepted"}]}
            ]
        }]}))?;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].target, "src/code.rs:5");
        assert_eq!(rows[0].severity, SecuritySeverity::High);
        assert_eq!(rows[0].message.as_deref(), Some("Finding"));
        assert_eq!(rows[0].installed_version, "");
        Ok(())
    }

    #[test]
    fn cyclonedx_joins_findings_to_components_and_honors_vex() -> Result<(), String> {
        let rows = cyclonedx(&json!({"bomFormat":"CycloneDX","specVersion":"1.6",
            "components":[{"bom-ref":"example-ref","name":"example","version":"1.0"}],
            "vulnerabilities":[
                {"id":"CVE-2026-1000","ratings":[{"severity":"critical"}],"affects":[{"ref":"example-ref"}]},
                {"id":"CVE-2026-1001","analysis":{"state":"not_affected"},"affects":[{"ref":"example-ref"}]}
            ]
        }))?;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].package_name, "example");
        assert_eq!(rows[0].installed_version, "1.0");
        assert_eq!(rows[0].severity, SecuritySeverity::Critical);
        Ok(())
    }

    #[test]
    fn spdx_associates_vulnerabilities_and_respects_assessment() -> Result<(), String> {
        let document = json!({"@graph":[
            {"type":"software_Package","spdxId":"pkg","name":"example","software_packageVersion":"1.0"},
            {"type":"Vulnerability","spdxId":"vuln","externalIdentifier":[{"identifier":"GHSA-mock"}]},
            {"type":"Vulnerability","spdxId":"fixed"},
            {"type":"Relationship","relationshipType":"hasAssociatedVulnerability","from":"pkg","to":["vuln","fixed"]},
            {"type":"CvssV3VulnAssessmentRelationship","relationshipType":"hasAssessmentFor","from":"vuln","to":["pkg"],"security_severity":"high"},
            {"type":"VexFixedVulnAssessmentRelationship","relationshipType":"fixedIn","from":"fixed","to":["pkg"]}
        ]});
        let rows = spdx(&document)?;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "GHSA-mock");
        assert_eq!(rows[0].installed_version, "1.0");
        assert_eq!(rows[0].severity, SecuritySeverity::High);
        assert!(spdx(&json!({"@graph":[{"type":"software_Package"}]})).is_err());
        Ok(())
    }
}
