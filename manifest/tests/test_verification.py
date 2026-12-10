"""Verification configuration and its collector wire format."""

import pytest
from pydantic import ValidationError

from scryr import GitHubDeliveryCollector, HealthCollector, JUnitCollector, Manifest
from scryr.delivery import ActionsBuildSource, GitHubDelivery, GitHubRepository
from scryr.references import ManifestRef
from scryr.verification import JUnitVerification


def test_verification_and_delivery_share_a_manifest() -> None:
    """The suite name, schedule and declared edge survive serialization."""
    suite = JUnitCollector(identifier="payment-contracts", every_seconds=300)
    verification = JUnitVerification(
        report_path=".cache/contracts.xml", connection=ManifestRef(identifier="Billing")
    )
    manifest = Manifest(
        identifier="checkout",
        title="Checkout",
        delivery=GitHubDelivery(
            repository=GitHubRepository(owner="example", identifier="checkout"),
            builds=ActionsBuildSource(workflow=".github/workflows/ci.yml"),
        ),
        verification=verification,
        collectors=[suite, GitHubDeliveryCollector(identifier="github-delivery")],
        connections=[Manifest(title="Billing")],
    )
    wire = manifest.model_dump(mode="json")
    assert wire["verification"] == {"reportPath": ".cache/contracts.xml", "connection": "Billing"}
    assert wire["collectors"][0] == {
        "name": "payment-contracts",
        "provider": "junit",
        "everySeconds": 300,
        "tokenEnv": None,
    }
    restored = Manifest.model_validate(wire)
    assert restored.verification is not None
    assert restored.verification.connection is not None
    assert restored.verification.connection.identifier == "Billing"
    assert restored.model_dump(mode="json") == wire
    assert "verification" not in Manifest(title="Legacy").model_dump()


def test_verification_requires_a_stable_identity_and_matching_collector() -> None:
    """Bind a declared verification report to exactly one named local collector."""
    verification = JUnitVerification(report_path="test-results.xml")
    suite = JUnitCollector(identifier="tests")
    with pytest.raises(ValidationError, match="verification configuration"):
        Manifest(identifier="api", collectors=[suite])
    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(verification=verification, collectors=[suite])
    with pytest.raises(ValidationError, match="exactly one JUnit collector"):
        Manifest(identifier="api", verification=verification)
    with pytest.raises(ValidationError, match="exactly one JUnit collector"):
        Manifest(
            identifier="api",
            verification=verification,
            collectors=[suite, JUnitCollector(identifier="more-tests")],
        )
    with pytest.raises(ValidationError, match="outgoing manifest connection"):
        Manifest(
            identifier="api",
            verification=JUnitVerification(
                report_path="test-results.xml", connection=ManifestRef(identifier="Billing")
            ),
            collectors=[suite],
        )
    with pytest.raises(ValidationError, match="Input should be None"):
        JUnitCollector.model_validate({"name": "tests", "token_env": "SCRYR_GH_TOKEN"})


@pytest.mark.parametrize("path", ["", ".", "../report.xml", "/build/results.xml", "C:/report.xml"])
def test_junit_report_path_stays_in_the_manifest_directory(path: str) -> None:
    """Reject paths using parents and absolute POSIX or Windows locations."""
    with pytest.raises(ValidationError, match="relative file path"):
        JUnitVerification(report_path=path)
    with pytest.raises(ValidationError, match="relative file path"):
        JUnitCollector(identifier="tests", report_path=path)


def test_independent_health_suites_round_trip_without_a_shared_source() -> None:
    """Each suite has its own collector identity, report path and display label."""
    suites = [
        JUnitCollector(identifier="units", report_path="junit/unit.xml", title="Unit Tests"),
        JUnitCollector(identifier="browser", report_path="junit/e2e.xml", title="Playwright"),
    ]
    manifest = Manifest(identifier="store", collectors=suites)
    wire = manifest.to_dict()
    assert "verification" not in wire
    assert [(suite["label"], suite["reportPath"]) for suite in wire["collectors"]] == [
        ("Unit Tests", "junit/unit.xml"),
        ("Playwright", "junit/e2e.xml"),
    ]
    assert Manifest.model_validate(wire).collectors == suites
    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(collectors=suites)
    with pytest.raises(ValidationError, match="report_path or a verification configuration"):
        Manifest(identifier="store", collectors=[suites[0], JUnitCollector(identifier="e2e")])
    with pytest.raises(ValidationError, match="not both"):
        Manifest(
            identifier="store",
            collectors=[suites[0]],
            verification=JUnitVerification(report_path="shared.xml"),
        )
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        HealthCollector.model_validate(
            {"name": "checks", "report_path": "health.json", "label": "Linters"}
        )
