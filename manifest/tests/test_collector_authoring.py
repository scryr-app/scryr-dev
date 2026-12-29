"""Provider-specific authoring declarations retain the collector wire contract."""

import pytest
from pydantic import TypeAdapter, ValidationError

import scryr
from scryr import (
    CollectorDeclaration,
    CollectorProvider,
    CycloneDXCollector,
    GitHubAlertStream,
    GitHubDeliveryCollector,
    GitHubVulnerabilitiesCollector,
    HealthCollector,
    JUnitCollector,
    K6Collector,
    Manifest,
    SARIFCollector,
    SecretPresenceCollector,
    SettingsCollector,
    SPDXCollector,
    TrivyCollector,
)


@pytest.mark.parametrize(
    ("declaration", "provider", "options"),
    [
        (GitHubDeliveryCollector(identifier="demo"), "github-delivery", {}),
        (
            HealthCollector(identifier="demo", report_path="health.json"),
            "health",
            {"reportPath": "health.json"},
        ),
        (JUnitCollector(identifier="demo"), "junit", {}),
        (K6Collector(identifier="demo"), "k6", {}),
        (SecretPresenceCollector(identifier="demo"), "secret-presence", {}),
        (
            SettingsCollector(
                identifier="demo", report_path="settings.json", public_env_vars={"HOST": "HOST"}
            ),
            "settings",
            {"reportPath": "settings.json", "publicEnvVars": {"HOST": "HOST"}},
        ),
        (TrivyCollector(identifier="demo"), "trivy", {}),
        (
            SARIFCollector(identifier="demo", report_path="report.sarif"),
            "sarif",
            {"reportPath": "report.sarif"},
        ),
        (
            CycloneDXCollector(identifier="demo", report_path="bom.json"),
            "cyclonedx",
            {"reportPath": "bom.json"},
        ),
        (
            SPDXCollector(identifier="demo", report_path="bom.json"),
            "spdx",
            {"reportPath": "bom.json"},
        ),
        (
            GitHubVulnerabilitiesCollector(
                identifier="demo", github_alerts=GitHubAlertStream.code_scanning
            ),
            "github-vulnerabilities",
            {"githubAlerts": "code-scanning"},
        ),
    ],
)
def test_named_collector_wire_contract(
    declaration, provider: str, options: dict[str, object]
) -> None:
    """The provider discriminator selects the concrete model and preserves its wire fields."""
    wire = {"name": "demo", "provider": provider, "everySeconds": None, "tokenEnv": None, **options}
    assert declaration.provider is CollectorProvider(provider)
    assert declaration.model_dump(mode="json") == wire
    restored = TypeAdapter(CollectorDeclaration).validate_python(wire)
    assert type(restored) is type(declaration)
    assert restored == declaration
    assert type(declaration).model_validate_json(declaration.model_dump_json()) == declaration
    with pytest.raises(ValidationError, match="provider"):
        type(declaration).model_validate({**wire, "provider": "metrics"})


def test_collector_options_in_manifest_round_trip() -> None:
    """A prebuilt list of JUnit declarations preserves scheduling and labels after export."""
    suites: list[CollectorDeclaration] = [
        JUnitCollector(
            identifier="demo", report_path="test/report.xml", title="Unit tests", every_seconds=300
        )
    ]
    manifest = Manifest(title="Service", identifier="demo", collectors=suites)
    wire = manifest.model_dump(mode="json")
    assert wire["collectors"] == [
        {
            "name": "demo",
            "provider": "junit",
            "everySeconds": 300,
            "tokenEnv": None,
            "reportPath": "test/report.xml",
            "label": "Unit tests",
        }
    ]
    restored = Manifest.model_validate(wire)
    assert isinstance(restored.collectors[0], JUnitCollector)
    assert restored.title == "Service"
    assert restored.identifier == "demo"
    assert restored.collectors[0].identifier == "demo"
    assert restored.collectors[0].title == "Unit tests"
    assert restored.model_dump(mode="json") == wire


def test_metrics_declaration_accepts_its_serialized_form() -> None:
    """The typed flat metrics declaration round-trips through the nested wire format."""
    from scryr import MetricsCollector, PrometheusSource

    declaration = MetricsCollector.http(
        identifier="http",
        source=PrometheusSource(endpoint="http://localhost:9090"),
        environment="test",
        job="api",
    )
    assert MetricsCollector.model_validate_json(declaration.model_dump_json()) == declaration
    wrong = {**declaration.model_dump(mode="json"), "provider": "junit"}
    with pytest.raises(ValidationError, match="provider"):
        MetricsCollector.model_validate(wrong)


def test_collectors_require_a_concrete_provider() -> None:
    """The authoring surface and serialized union have no generic fallback."""
    with pytest.raises(ValidationError, match="integration"):
        scryr.Collector.model_validate({"name": "missing-provider"})
    with pytest.raises(ValidationError, match="union_tag_not_found"):
        Manifest.model_validate({"collectors": [{"name": "missing-provider"}]})
