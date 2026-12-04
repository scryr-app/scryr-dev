"""Security configuration and its collector wire format."""

import pytest
from pydantic import ValidationError

from scryr import Collector, Manifest, TrivySecurity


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
