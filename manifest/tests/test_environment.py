"""Exercise deployment-specific source execution and export."""

import sys
from typing import TYPE_CHECKING, cast

import pytest

from scryr import Environment, current_environment, run_manifest_file

if TYPE_CHECKING:
    from pathlib import Path


@pytest.fixture
def deployment_manifest(tmp_path: Path) -> Path:
    """One document with deployment-specific collector and card declarations."""
    path = tmp_path / "index.scry"
    path.write_text(
        """from scryr import (
    Connection,
    ConnectionType,
    Diagram,
    DiagramRef,
    Environment,
    JUnitCollector,
    LocalService,
    Manifest,
    current_environment,
)


def api_manifest(environment: Environment) -> Manifest:
    assert isinstance(environment, Environment)
    return Manifest(
        identifier="orders-api",
        title="Orders API",
        description=f"Orders API in {environment}",
        collectors=[
            JUnitCollector(identifier="api-tests", report_path=f"reports/{environment}/junit.xml")
        ],
        local_services=[
            LocalService(
                id="orders-api",
                title="Orders service",
                start=["python", "-m", "http.server", "8080"],
                health="http://127.0.0.1:8080",
            )
        ],
        connections=[
            Connection(target=detail, kind=ConnectionType.contains_diagram),
            Connection(
                target=DiagramRef(identifier="audit-detail"),
                kind=ConnectionType.contains_diagram,
            ),
        ],
    )


store = Manifest(title="Store")
detail = Diagram(title="Order storage", manifests=[store])
audit-detail = Diagram(title="Audit detail", manifests=[store])
api = api_manifest(current_environment())
orders = Diagram(title="Orders", manifests=[api])
"""
    )
    return path


def test_environment_scopes_declarations_and_links(
    deployment_manifest: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Each export uses its own collector settings, block data, and diagram targets."""
    monkeypatch.setenv("SCRYR_DEPLOYMENT", "staging")
    for deployment in (Environment.PROD, Environment.QA, None):
        records = cast("list[dict]", run_manifest_file(deployment_manifest, environment=deployment))
        expected = str(deployment or Environment.STAGING)
        values = {record["variable_name"]: record[record["kind"]] for record in records}
        api = values["api"]
        assert api["manifestId"] == f"orders-api:environment:{expected}"
        assert api["info"]["description"] == f"Orders API in {expected}"
        assert api["collectors"][0]["reportPath"] == f"reports/{expected}/junit.xml"
        assert api["localServices"][0]["id"] == f"orders-api.environment.{expected}"
        assert [edge["target"] for edge in api["connections"]] == [
            f"detail@{expected}",
            f"audit-detail@{expected}",
        ]
        assert values["orders"]["environment"] == expected
        assert values["orders"]["manifests"][0] == api
        assert values["audit-detail"]["environment"] == expected

    assert current_environment() is Environment.STAGING


def test_local_environment_targets_workstation_services(
    deployment_manifest: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Local reports and children have their own scope while the runner uses declared IDs."""
    monkeypatch.setenv("SCRYR_DEPLOYMENT", "local")
    records = cast("list[dict]", run_manifest_file(deployment_manifest))
    values = {record["variable_name"]: record[record["kind"]] for record in records}
    assert values["orders"]["environment"] == "local"
    assert values["api"]["manifestId"] == "orders-api:environment:local"
    assert values["api"]["connections"][0]["target"] == "detail@local"
    assert values["api"]["localServices"][0]["id"] == "orders-api"


def test_unscoped_environment_keeps_existing_wire_identities(
    deployment_manifest: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An unspecified deployment preserves the existing schema and identities."""
    monkeypatch.delenv("SCRYR_DEPLOYMENT", raising=False)

    records = cast("list[dict]", run_manifest_file(deployment_manifest))
    values = {record["variable_name"]: record[record["kind"]] for record in records}
    api = values["api"]
    assert api["manifestId"] == "orders-api"
    assert api["info"]["description"] == "Orders API in dev"
    assert api["localServices"][0]["id"] == "orders-api"
    assert "environment" not in values["orders"]
    assert [edge["target"] for edge in api["connections"]] == ["detail", "audit-detail"]


def test_invalid_configured_deployment_is_rejected(
    deployment_manifest: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Misspelled deployment names fail before producing any scoped output."""
    monkeypatch.setenv("SCRYR_DEPLOYMENT", "production")
    with pytest.raises(
        ValueError, match="SCRYR_DEPLOYMENT must be local, dev, staging, qa, or prod"
    ):
        run_manifest_file(deployment_manifest)


def test_environment_preserves_non_module_cache_entries(
    deployment_manifest: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Browser runtimes can register objects without a Python namespace in sys.modules."""
    proxy = object()
    monkeypatch.setitem(sys.modules, "browser_proxy", proxy)
    run_manifest_file(deployment_manifest, environment=Environment.DEV)
    assert sys.modules["browser_proxy"] is proxy


def test_environment_reloads_local_imports(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Python and Scryr helpers resolve afresh in successive scoped executions."""
    monkeypatch.delenv("SCRYR_DEPLOYMENT", raising=False)
    (tmp_path / "deployment_settings.py").write_text(
        "from scryr import current_environment\ndeployment = current_environment()\n"
    )
    helper = tmp_path / "deployment_blocks.scry"
    helper.write_text(
        "from scryr import Manifest\n"
        "from deployment_settings import deployment\n"
        "api = Manifest(title=f'API in {deployment}')\n"
    )
    path = tmp_path / "index.scry"
    path.write_text("from deployment_blocks import api\n")

    for deployment in (None, Environment.QA, Environment.PROD, None):
        records = cast("list[dict]", run_manifest_file(path, environment=deployment))
        assert records[0]["manifest"]["name"] == f"API in {deployment or Environment.DEV}"
