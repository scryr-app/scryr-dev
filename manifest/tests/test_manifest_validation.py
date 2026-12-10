"""Tests for Manifest field validation, constraints, and extra field rejection."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from scryr import Connection, ConnectionType, DiagramRef, ForgeRef, ManifestRef, Markdown
from scryr.manifest import Forge, Info, Link, Manifest


def test_manifest_rejects_unknown_fields() -> None:
    """Manifest forbids extra unknown fields via Pydantic config."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        Manifest.model_validate({"name": "Strict", "unknown_field": "nope"})


def test_link_rejects_unknown_fields() -> None:
    """Link model forbids unknown fields via Pydantic config."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        Link.model_validate(
            {
                "site_name": "Docs",
                "http_url": "https://example.com",
                "extra": "nope",
            }
        )


def test_forge_rejects_unknown_top_level_fields() -> None:
    """Forge forbids unknown Scryr wrapper fields while modeled mise entries stay typed."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        Forge.model_validate({"name": "Strict", "unknown_field": "nope"})


def test_manifest_default_list_fields_are_isolated_per_instance() -> None:
    """List defaults are isolated; mutating one instance does not affect another."""
    first = Manifest(title="First")
    second = Manifest(title="Second")

    first.connections.append(Manifest(title="OtherService"))
    first.tags.append("tagged")
    first.info.docs.append(Link(title="Docs", http_url="https://docs.example.com"))
    first.forges.append(ForgeRef(identifier="node"))

    assert second.connections == []
    assert second.tags == []
    assert second.info.docs == []
    assert second.forges == []


def test_manifest_serializes_typed_connections_as_name_references() -> None:
    """Typed connections retain their metadata without embedding the target manifest."""
    queue = Manifest(title="Orders queue", description="Queue details")
    worker = Manifest(
        title="Worker",
        connections=[
            Connection(
                target=queue,
                kind=ConnectionType.pulls_from,
                description=Markdown("Read **orders**."),
            ),
            Connection(target=ManifestRef(identifier="API")),
            queue,
        ],
    )

    connections = worker.to_dict()["connections"]
    assert connections[:2] == [
        {"target": "Orders queue", "kind": "pulls_from", "description": "Read **orders**."},
        {"target": "API", "kind": None, "description": None},
    ]
    assert connections[2]["name"] == "Orders queue"
    assert Manifest.model_validate_json(worker.model_dump_json()).to_dict() == worker.to_dict()

    with pytest.raises(ValidationError, match="Connection target must have a block title"):
        Connection(target=Manifest(title=" "))
    assert Connection(target=ManifestRef(identifier="API")).kind is None
    for kind in ("other", "connects_to", "typo"):
        with pytest.raises(ValidationError, match="kind"):
            Connection.model_validate({"target": "API", "kind": kind})


def test_manifest_serializes_child_diagram_connections() -> None:
    """Child diagram links use stable diagram identifiers in the same connections list."""
    connection = Connection(
        target=DiagramRef(identifier="orders-detail"), kind=ConnectionType.contains_diagram
    )
    parent = Manifest(title="Orders", connections=[connection])
    assert parent.to_dict()["connections"] == [
        {"target": "orders-detail", "kind": "contains_diagram", "description": None},
    ]
    assert Manifest.model_validate_json(parent.model_dump_json()).connections == [connection]
    with pytest.raises(ValidationError, match="must be a Diagram or DiagramRef"):
        Connection(target=Manifest(title="Orders"), kind=ConnectionType.contains_diagram)


def test_manifest_accepts_typed_documentation_and_website_links() -> None:
    """The Manifest constructor can set both link lists on Info."""
    docs = [Link(title="Architecture RFC", http_url="https://docs.example.com/rfc")]
    website = [Link(title="Public API", http_url="https://api.example.com")]
    manifest = Manifest(title="DocsTypes", docs=docs, website=website)

    assert manifest.info.docs == docs
    assert manifest.info.website == website

    with pytest.raises(ValidationError, match=r"docs\.0"):
        Info.model_validate({"docs": ["https://docs.example.com/rfc"]})


@pytest.mark.parametrize("field", ["min_replicas", "max_replicas", "minReplicas", "maxReplicas"])
def test_info_rejects_removed_replica_fields(field: str) -> None:
    """Removed replica fields are rejected in source and serialized manifests."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        Manifest.model_validate({"name": "Service", "info": {field: 2}})


def test_info_schema_and_serialization_omit_replica_fields() -> None:
    """Default manifests and published schemas no longer advertise replicas."""
    removed = {"min_replicas", "max_replicas", "minReplicas", "maxReplicas"}
    assert removed.isdisjoint(Manifest(title="Service").to_dict()["info"])
    assert removed.isdisjoint(Info.model_json_schema()["properties"])
