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
    collector = TrivyCollector(identifier="security")
    with pytest.raises(ValidationError, match="requires a security configuration"):
        Manifest(identifier="api", collectors=[collector])
    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(security=scan, collectors=[collector])
    with pytest.raises(ValidationError, match="exactly one Trivy collector"):
        Manifest(identifier="api", security=scan)
    with pytest.raises(ValidationError, match="relative file path"):
        TrivySecurity(report_path="../trivy.json")
    manifest = Manifest(identifier="api", security=scan, collectors=[collector])
    wire = manifest.model_dump(mode="json")
    assert wire["security"] == {"reportPath": ".cache/security/trivy.json"}
    assert Manifest.model_validate(wire).security == scan
    assert "security" not in Manifest(title="Legacy").model_dump()


def test_multiple_security_collectors_and_github_options() -> None:
    """Bind reports and repository streams to one stable block."""
    credential_env = "SCRYR_GITHUB_TOKEN"
    collectors = [
        SARIFCollector(identifier="binary", report_path="reports/binary.sarif"),
        CycloneDXCollector(identifier="image", report_path="reports/image.json"),
        SPDXCollector(identifier="sbom", report_path="reports/sbom.json"),
        GitHubVulnerabilitiesCollector(
            identifier="github-code",
            github_repository=GitHubRepository(owner="org", identifier="repo"),
            github_alerts=GitHubAlertStream.code_scanning,
            github_path="api",
            token_env=credential_env,
        ),
    ]
    manifest = Manifest(identifier="api", collectors=collectors)
    wire = manifest.model_dump(mode="json")
    assert wire["collectors"][0]["reportPath"] == "reports/binary.sarif"
    assert wire["collectors"][3]["githubAlerts"] == "code-scanning"
    assert Manifest.model_validate(wire).collectors == collectors
    with pytest.raises(ValidationError, match="Field required"):
        SPDXCollector.model_validate({"name": "missing"})
    with pytest.raises(ValidationError, match="require github_repository"):
        Manifest(
            identifier="api",
            collectors=[GitHubVulnerabilitiesCollector(identifier="github")],
        )
