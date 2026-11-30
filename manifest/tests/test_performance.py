"""Performance configuration and its collection wire format."""

import pytest
from pydantic import ValidationError

from scryr import Collection, K6Performance, Manifest


def test_performance_collection_round_trips() -> None:
    """A named k6 collection serializes on its owning manifest."""
    performance = K6Performance(
        report_path="results/k6.json", scenario=" Checkout ", environment="staging"
    )
    collection = Collection(name="checkout-performance", provider="k6", every_seconds=60)
    manifest = Manifest(
        manifest_id="checkout-api", performance=performance, collections=[collection]
    )

    wire = manifest.model_dump(mode="json")
    assert wire["performance"] == {
        "reportPath": "results/k6.json",
        "scenario": "Checkout",
        "environment": "staging",
    }
    assert wire["collections"][0]["everySeconds"] == 60
    assert Manifest.model_validate(wire).performance == performance
    assert "performance" not in Manifest(name="Existing block").model_dump()


def test_performance_requires_a_stable_manifest_and_exactly_one_collection() -> None:
    """Reject configs that cannot identify one performance report source."""
    performance = K6Performance(report_path="k6.json", scenario="Checkout", environment="staging")
    collection = Collection(name="checkout-performance", provider="k6")
    with pytest.raises(ValidationError, match="requires a performance configuration"):
        Manifest(manifest_id="checkout-api", collections=[collection])
    with pytest.raises(ValidationError, match="stable manifest_id"):
        Manifest(performance=performance, collections=[collection])
    with pytest.raises(ValidationError, match="exactly one k6 collection"):
        Manifest(manifest_id="checkout-api", performance=performance)
    second = Collection(name="other-performance", provider="k6")
    with pytest.raises(ValidationError, match="exactly one k6 collection"):
        Manifest(
            manifest_id="checkout-api",
            performance=performance,
            collections=[collection, second],
        )


@pytest.mark.parametrize(
    ("report_path", "scenario", "environment"),
    [
        ("../k6.json", "Checkout", "staging"),
        ("k6.json", "  ", "staging"),
        ("k6.json", "Checkout", ""),
        ("k6.json", "Checkout", "a" * 257),
    ],
)
def test_performance_requires_a_local_path_and_valid_labels(
    report_path: str, scenario: str, environment: str
) -> None:
    """Reject paths outside the entrypoint directory and invalid display labels."""
    with pytest.raises(ValidationError):
        K6Performance(report_path=report_path, scenario=scenario, environment=environment)


def test_performance_collection_rejects_credentials() -> None:
    """k6 reports are read from a local file."""
    env_name = "K6_TOKEN"
    with pytest.raises(ValidationError, match="does not accept token_env"):
        Collection(name="checkout-performance", provider="k6", token_env=env_name)
