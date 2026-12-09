"""Verification configuration and its collector wire format."""

import pytest
from pydantic import ValidationError

from scryr import GitHubDeliveryCollector, HealthCollector, JUnitCollector, Manifest
from scryr.delivery import ActionsBuildSource, GitHubDelivery, GitHubRepository
from scryr.references import ManifestRef
from scryr.verification import JUnitVerification


def test_verification_and_delivery_share_a_manifest() -> None:
    """The suite name, schedule and declared edge survive serialization."""
    suite = JUnitCollector(name="payment-contracts", every_seconds=300)
    verification = JUnitVerification(
        report_path=".cache/contracts.xml", connection=ManifestRef(name="Billing")
    )
    manifest = Manifest(
        manifest_id="checkout",
        name="Checkout",
        delivery=GitHubDelivery(
            repository=GitHubRepository(owner="example", name="checkout"),
            builds=ActionsBuildSource(workflow=".github/workflows/ci.yml"),
        ),
        verification=verification,
        collectors=[suite, GitHubDeliveryCollector(name="github-delivery")],
        connections=[Manifest(name="Billing")],
    )
    wire = manifest.model_dump(mode="json")
    assert wire["verification"] == {"reportPath": ".cache/contracts.xml", "connection": "Billing"}
    assert wire["collectors"][0] == {
        "name": "payment-contracts",
        "provider": "junit",
        "everySeconds": 300,
        "tokenEnv": None,
    }
    assert Manifest.model_validate(wire).verification == verification
    assert "verification" not in Manifest(name="Legacy").model_dump()


def test_verification_requires_a_stable_identity_and_matching_collector() -> None:
    """Bind a declared verification report to exactly one named local collector."""
    verification = JUnitVerification(report_path="test-results.xml")
    suite = JUnitCollector(name="tests")
    with pytest.raises(ValidationError, match="verification configuration"):
        Manifest(manifest_id="api", collectors=[suite])
    with pytest.raises(ValidationError, match="stable manifest_id"):
        Manifest(verification=verification, collectors=[suite])
    with pytest.raises(ValidationError, match="exactly one JUnit collector"):
        Manifest(manifest_id="api", verification=verification)
    with pytest.raises(ValidationError, match="exactly one JUnit collector"):
        Manifest(
            manifest_id="api",
            verification=verification,
            collectors=[suite, JUnitCollector(name="more-tests")],
        )
    with pytest.raises(ValidationError, match="outgoing manifest connection"):
        Manifest(
            manifest_id="api",
            verification=JUnitVerification(
                report_path="test-results.xml", connection=ManifestRef(name="Billing")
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
        JUnitCollector(name="tests", report_path=path)


def test_independent_health_suites_round_trip_without_a_shared_source() -> None:
    """Each suite has its own collector identity, report path and display label."""
    suites = [
        JUnitCollector(name="units", report_path="junit/unit.xml", label="Unit Tests"),
        JUnitCollector(name="browser", report_path="junit/e2e.xml", label="Playwright"),
    ]
    manifest = Manifest(manifest_id="store", collectors=suites)
    wire = manifest.to_dict()
    assert "verification" not in wire
    assert [(suite["label"], suite["reportPath"]) for suite in wire["collectors"]] == [
        ("Unit Tests", "junit/unit.xml"),
        ("Playwright", "junit/e2e.xml"),
    ]
    assert Manifest.model_validate(wire).collectors == suites
    with pytest.raises(ValidationError, match="stable manifest_id"):
        Manifest(collectors=suites)
    with pytest.raises(ValidationError, match="report_path or a verification configuration"):
        Manifest(manifest_id="store", collectors=[suites[0], JUnitCollector(name="e2e")])
    with pytest.raises(ValidationError, match="not both"):
        Manifest(
            manifest_id="store",
            collectors=[suites[0]],
            verification=JUnitVerification(report_path="shared.xml"),
        )
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        HealthCollector.model_validate(
            {"name": "checks", "report_path": "health.json", "label": "Linters"}
        )
