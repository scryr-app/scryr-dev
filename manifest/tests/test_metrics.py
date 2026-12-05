"""Verify public metrics declarations use the collector wire contract."""

from json import loads

import pytest
from pydantic import ValidationError

from scryr import CardType, Manifest, MetricQuery, MetricsCollector, PrometheusSource, UpperLimit


def test_http_metrics_preset_exports_queries() -> None:
    """The preset emits the standard queries and collection defaults."""
    source = PrometheusSource(endpoint="http://127.0.0.1:9090")
    collector = MetricsCollector.http(
        name="http", source=source, environment="local", job="northwind"
    )
    manifest = Manifest(name="API", manifest_id="api", collectors=[collector])
    wire = loads(manifest.model_dump_json())
    config = wire["collectors"][0]["metrics"]
    assert wire["collectors"][0]["provider"] == "metrics"
    assert config["windowSeconds"] == 1800
    assert config["stepSeconds"] == 60
    assert [query["unit"] for query in config["queries"]] == ["s", "{request}/s", "%"]
    assert 'job="northwind"' in config["queries"][0]["expression"]


def test_custom_metrics_round_trip_and_require_identity() -> None:
    """An explicitly configured collector survives a manifest JSON round trip."""
    credential_variable = "METRICS_TOKEN"
    collector = MetricsCollector(
        name="latency",
        source=PrometheusSource(
            endpoint="https://prometheus.example.com", token_env=credential_variable
        ),
        environment="staging",
        queries=[
            MetricQuery(
                name="p95",
                expression="api:request_p95_seconds",
                unit="s",
                threshold=UpperLimit(value=0.3),
            )
        ],
        window_seconds=300,
        step_seconds=15,
    )
    with pytest.raises(ValidationError, match="stable manifest_id"):
        Manifest(name="API", collectors=[collector])

    manifest = Manifest(
        name="API", manifest_id="api", collectors=[collector], card_types=[CardType.METRICS]
    )
    wire = loads(manifest.model_dump_json())
    config = wire["collectors"][0]["metrics"]
    assert config["source"]["tokenEnv"] == credential_variable
    assert config["queries"][0]["threshold"] == {"value": 0.3}
    assert loads(Manifest.model_validate(wire).model_dump_json()) == wire
