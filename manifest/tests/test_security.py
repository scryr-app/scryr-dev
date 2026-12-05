"""Security configuration and its collector wire format."""

import pytest
from pydantic import ValidationError

from scryr import Collector, GitHubRepository, Manifest, TrivySecurity


def test_security_requires_a_stable_manifest_and_exactly_one_collector() -> None:
    """Bind the local scan to a named collector and preserve its relative path."""
    scan = TrivySecurity(report_path=".cache/security/trivy.json")
    collector = Collector(name="security", provider="trivy")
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
        Collector(name="binary", provider="sarif", report_path="reports/binary.sarif"),
        Collector(name="image", provider="cyclonedx", report_path="reports/image.json"),
        Collector(name="sbom", provider="spdx", report_path="reports/sbom.json"),
        Collector(
            name="github-code",
            provider="github-vulnerabilities",
            github_repository=GitHubRepository(owner="org", name="repo"),
            github_alerts="code-scanning",
            github_path="api",
            token_env=credential_env,
        ),
    ]
    manifest = Manifest(manifest_id="api", collectors=collectors)
    wire = manifest.model_dump(mode="json")
    assert wire["collectors"][0]["reportPath"] == "reports/binary.sarif"
    assert wire["collectors"][3]["githubAlerts"] == "code-scanning"
    assert Manifest.model_validate(wire).collectors == collectors
    with pytest.raises(ValidationError, match="requires report_path"):
        Collector(name="missing", provider="spdx")
    with pytest.raises(ValidationError, match="require github_repository"):
        Manifest(
            manifest_id="api",
            collectors=[Collector(name="github", provider="github-vulnerabilities")],
        )
