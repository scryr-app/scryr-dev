"""Security configuration and its collector wire format."""

import pytest
from pydantic import ValidationError

from scryr import (
    CycloneDXCollector,
    GitHubAlertStream,
    GitHubRepository,
    GitHubVulnerabilitiesCollector,
    Manifest,
    SARIFCollector,
    SPDXCollector,
    TrivyCollector,
    TrivySecurity,
)


def test_security_requires_a_stable_manifest_and_exactly_one_collector() -> None:
    """Bind the local scan to a named collector and preserve its relative path."""
    scan = TrivySecurity(report_path=".cache/security/trivy.json")
    collector = TrivyCollector(name="security")
    with pytest.raises(ValidationError, match="requires a security configuration"):
        Manifest(manifest_id="api", collectors=[collector])
    with pytest.raises(ValidationError, match="stable manifest_id"):
        Manifest(security=scan, collectors=[collector])
    with pytest.raises(ValidationError, match="exactly one Trivy collector"):
        Manifest(manifest_id="api", security=scan)
    with pytest.raises(ValidationError, match="relative file path"):
        TrivySecurity(report_path="../trivy.json")
    manifest = Manifest(manifest_id="api", security=scan, collectors=[collector])
    wire = manifest.model_dump(mode="json")
    assert wire["security"] == {"reportPath": ".cache/security/trivy.json"}
    assert Manifest.model_validate(wire).security == scan
    assert "security" not in Manifest(name="Legacy").model_dump()


def test_multiple_security_collectors_and_github_options() -> None:
    """Bind reports and repository streams to one stable block."""
    credential_env = "SCRYR_GITHUB_TOKEN"
    collectors = [
        SARIFCollector(name="binary", report_path="reports/binary.sarif"),
        CycloneDXCollector(name="image", report_path="reports/image.json"),
        SPDXCollector(name="sbom", report_path="reports/sbom.json"),
        GitHubVulnerabilitiesCollector(
            name="github-code",
            github_repository=GitHubRepository(owner="org", name="repo"),
            github_alerts=GitHubAlertStream.code_scanning,
            github_path="api",
            token_env=credential_env,
        ),
    ]
    manifest = Manifest(manifest_id="api", collectors=collectors)
    wire = manifest.model_dump(mode="json")
    assert wire["collectors"][0]["reportPath"] == "reports/binary.sarif"
    assert wire["collectors"][3]["githubAlerts"] == "code-scanning"
    assert Manifest.model_validate(wire).collectors == collectors
    with pytest.raises(ValidationError, match="Field required"):
        SPDXCollector.model_validate({"name": "missing"})
    with pytest.raises(ValidationError, match="require github_repository"):
        Manifest(
            manifest_id="api",
            collectors=[GitHubVulnerabilitiesCollector(name="github")],
        )
