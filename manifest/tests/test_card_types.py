"""Explicit card selection and new evidence source declarations."""

import pytest
from pydantic import ValidationError

from scryr import (
    CardType,
    Diagram,
    GitHubDeliveryCollector,
    HealthCollector,
    JUnitCollector,
    LocalService,
    Manifest,
    SecretPresenceCollector,
    SecretRequirement,
    SettingsCollector,
)


def test_card_types_distinguish_omitted_empty_and_explicit_lists() -> None:
    """Older manifests infer cards, while an explicit list controls the available cards."""
    assert "cardTypes" not in Manifest().to_dict()
    assert Manifest(card_types=[]).to_dict()["cardTypes"] == []
    selected = list(CardType)
    service = LocalService(
        id="sample-api", title="Sample API", start=["mise", "run", "api"], health="http://127.0.0.1"
    )
    payload = Manifest(card_types=selected, local_services=[service]).to_dict()
    assert payload["cardTypes"] == [
        "info",
        "health",
        "vulnerabilities",
        "secrets",
        "artifacts",
        "deployments",
        "runtime",
        "metrics",
    ]
    assert Manifest.model_validate(payload).card_types == selected

    with pytest.raises(ValidationError, match="Card types must be unique"):
        Manifest(card_types=[CardType.INFO, CardType.INFO])
    with pytest.raises(ValidationError, match="vulnerabilities"):
        Manifest.model_validate({"cardTypes": ["security"]})


def test_local_runtime_card_round_trips_service_configuration() -> None:
    """Runtime cards declare ordered services and reject invalid local commands."""
    api = LocalService(
        id="example-api",
        title="Example API",
        start=["mise", "run", "api"],
        health="http://127.0.0.1:8080/ready",
        service_port=8000,
    )
    web = LocalService(
        id="example-web",
        title="Example Web",
        start=["mise", "run", "web"],
        health="http://127.0.0.1:3000/",
    )
    manifest = Manifest(local_services=[api, web])
    payload = manifest.to_dict()
    assert "localServices" not in Manifest().to_dict()
    assert payload["localServices"] == [
        {
            "id": "example-api",
            "name": "Example API",
            "start": ["mise", "run", "api"],
            "health": "http://127.0.0.1:8080/ready",
            "servicePort": 8000,
        },
        {
            "id": "example-web",
            "name": "Example Web",
            "start": ["mise", "run", "web"],
            "health": "http://127.0.0.1:3000/",
        },
    ]
    assert Manifest.model_validate(payload).local_services == [api, web]

    with pytest.raises(ValidationError, match="requires local_services"):
        Manifest(card_types=[CardType.RUNTIME])
    with pytest.raises(ValidationError, match="must be unique"):
        Manifest(local_services=[api, api])
    with pytest.raises(ValidationError, match="Health must be a loopback"):
        LocalService.model_validate({**api.model_dump(), "health": "http://example.com"})
    with pytest.raises(ValidationError, match="Start needs an executable"):
        LocalService.model_validate({**api.model_dump(), "start": [" "]})


def test_health_and_secrets_configuration_round_trips() -> None:
    """The typed card selectors leave provider and requirement configuration available."""
    health = HealthCollector(identifier="verify", report_path="reports/checks.json")
    presence = SecretPresenceCollector(identifier="required-secrets")
    secret = SecretRequirement(identifier="SERVICE_KEY", environment="production")
    manifest = Manifest(
        identifier="api",
        card_types=[],
        collectors=[health, presence],
        secrets=[secret],
    )
    payload = manifest.to_dict()
    assert payload["collectors"][0]["reportPath"] == "reports/checks.json"
    assert "reportPath" not in payload["collectors"][1]
    assert payload["secrets"] == [{"name": "SERVICE_KEY", "environment": "production"}]
    decoded = Manifest.model_validate(payload)
    assert decoded.card_types == []
    assert decoded.collectors == [health, presence]
    assert decoded.secrets == [secret]


def test_health_collection_rejects_invalid_report_configuration() -> None:
    """Health reports must stay within the source directory and belong to a stable block."""
    with pytest.raises(ValidationError, match="Field required"):
        HealthCollector.model_validate({"name": "verify"})
    with pytest.raises(ValidationError, match="relative file path"):
        HealthCollector(identifier="verify", report_path="../checks.json")
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        GitHubDeliveryCollector.model_validate({"name": "build", "report_path": "checks.json"})
    health = HealthCollector(identifier="verify", report_path="checks.json")
    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(collectors=[health])


def test_secret_requirements_are_names_only_and_environment_scoped() -> None:
    """A collector can only observe declared names, with one requirement per environment."""
    secret = SecretRequirement(identifier="SERVICE_KEY", environment="production")
    presence = SecretPresenceCollector(identifier="required-secrets")
    env_name = "SERVICE_KEY"

    with pytest.raises(ValidationError, match="requires secret declarations"):
        Manifest(identifier="api", collectors=[presence])
    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(secrets=[secret])
    with pytest.raises(ValidationError, match="at most one secret-presence collector"):
        Manifest(
            identifier="api",
            secrets=[secret],
            collectors=[presence, SecretPresenceCollector(identifier="other-secrets")],
        )
    with pytest.raises(ValidationError, match="unique within an environment"):
        Manifest(identifier="api", secrets=[secret, secret])
    with pytest.raises(ValidationError, match="Input should be None"):
        SecretPresenceCollector.model_validate({"name": "required-secrets", "token_env": env_name})
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        SecretRequirement.model_validate(
            {"name": "SERVICE_KEY", "environment": "production", "value": "unexpected"}
        )
    with pytest.raises(ValidationError, match="string_pattern_mismatch"):
        SecretRequirement(identifier="invalid key", environment="production")
    with pytest.raises(ValidationError, match="string_pattern_mismatch"):
        SecretRequirement(identifier="SERVICE_KEY", environment="there and back")

    assert (
        len(
            Manifest(
                identifier="api",
                secrets=[
                    secret,
                    SecretRequirement(identifier=secret.identifier, environment="staging"),
                ],
            ).secrets
        )
        == 2
    )


def test_nested_secret_validation_errors_hide_rejected_values() -> None:
    """Manifest and diagram diagnostics keep the field path without displaying its input."""
    rejected = "sensitive-test-input"
    manifest = {
        "manifestId": "api",
        "secrets": [{"name": "API_KEY", "environment": "production", "value": rejected}],
    }
    with pytest.raises(ValidationError, match=r"secrets\.0\.value") as manifest_error:
        Manifest.model_validate(manifest)
    with pytest.raises(ValidationError, match=r"manifests\.0\.secrets\.0\.value") as diagram_error:
        Diagram.model_validate({"manifests": [manifest]})
    assert rejected not in str(manifest_error.value)
    assert rejected not in str(diagram_error.value)


def test_setting_collector_round_trips_public_names() -> None:
    """A Setting collector can map a source name to a canonical variable."""
    collector = SettingsCollector(
        identifier="api-helm",
        report_path="reports/helm.json",
        public_env_vars={"HTTP_PORT": "PORT"},
    )
    manifest = Manifest(identifier="api", collectors=[collector], card_types=[CardType.SETTING])
    payload = manifest.to_dict()
    assert payload["cardTypes"] == ["secrets"]
    assert payload["collectors"][0]["publicEnvVars"] == {"HTTP_PORT": "PORT"}
    assert Manifest.model_validate(payload).collectors == [collector]

    with pytest.raises(ValidationError, match="stable manifest identifier"):
        Manifest(collectors=[collector])
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        JUnitCollector.model_validate({"name": "api-tests", "public_env_vars": {"PORT": "PORT"}})


def test_local_runtime_tcp_probe_requires_an_explicit_loopback_port() -> None:
    """A database runtime service exposes its local listener without using HTTP."""
    config = {
        "id": "database",
        "name": "Database",
        "start": ["mise", "run", "database"],
        "servicePort": 5432,
    }
    service = LocalService.model_validate({**config, "health": "tcp://127.0.0.1:15432"})
    assert Manifest(local_services=[service]).to_dict()["localServices"] == [
        {**config, "health": "tcp://127.0.0.1:15432"}
    ]
    for invalid in ("tcp://127.0.0.1", "tcp://127.0.0.1:5432/query", "tcp://example.com:5432"):
        with pytest.raises(ValidationError, match="Health must be a loopback"):
            LocalService.model_validate({**config, "health": invalid})
