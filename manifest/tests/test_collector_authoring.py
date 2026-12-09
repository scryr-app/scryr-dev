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
        (GitHubDeliveryCollector(name="demo"), "github-delivery", {}),
        (
            HealthCollector(name="demo", report_path="health.json"),
            "health",
            {"reportPath": "health.json"},
        ),
        (JUnitCollector(name="demo"), "junit", {}),
        (K6Collector(name="demo"), "k6", {}),
        (SecretPresenceCollector(name="demo"), "secret-presence", {}),
        (
            SettingsCollector(
                name="demo", report_path="settings.json", public_env_vars={"HOST": "HOST"}
            ),
            "settings",
            {"reportPath": "settings.json", "publicEnvVars": {"HOST": "HOST"}},
        ),
        (TrivyCollector(name="demo"), "trivy", {}),
        (
            SARIFCollector(name="demo", report_path="report.sarif"),
            "sarif",
            {"reportPath": "report.sarif"},
        ),
        (
            CycloneDXCollector(name="demo", report_path="bom.json"),
            "cyclonedx",
            {"reportPath": "bom.json"},
        ),
        (SPDXCollector(name="demo", report_path="bom.json"), "spdx", {"reportPath": "bom.json"}),
        (
            GitHubVulnerabilitiesCollector(
                name="demo", github_alerts=GitHubAlertStream.code_scanning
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
            name="demo", report_path="test/report.xml", label="Unit tests", every_seconds=300
        )
    ]
    manifest = Manifest(name="Service", manifest_id="demo", collectors=suites)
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
    assert restored.model_dump(mode="json") == wire


def test_metrics_declaration_accepts_its_serialized_form() -> None:
    """The typed flat metrics declaration round-trips through the nested wire format."""
    from scryr import MetricsCollector, PrometheusSource

    declaration = MetricsCollector.http(
        name="http",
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
    assert not hasattr(scryr, "Collector")
    with pytest.raises(ValidationError, match="union_tag_not_found"):
        Manifest.model_validate({"collectors": [{"name": "missing-provider"}]})
