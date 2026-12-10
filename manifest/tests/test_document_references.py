"""Document-scoped resolution of typed manifest, diagram and forge references."""

import json
from typing import TYPE_CHECKING, cast

import pytest
from pydantic import ValidationError

from scryr import (
    Connection,
    Diagram,
    DiagramRef,
    ForgeRef,
    Manifest,
    ManifestRef,
    run_manifest_file,
)

if TYPE_CHECKING:
    from pathlib import Path


def test_typed_references_emit_existing_wire_identifiers(tmp_path: Path) -> None:
    """Direct and forward declarations resolve in top-level, nested and query-selected blocks."""
    path = tmp_path / "index.scry"
    path.write_text(
        """from scryr import (
    Connection, ConnectionType, Diagram, DiagramRef, Forge, ForgeRef, Manifest, ManifestRef
)
tools = Forge(identifier="Tools")
child = Diagram(title="Child Display Name")
api = Manifest(
    title="API", forges=[tools, ForgeRef(identifier="Later Forge")], connections=[
        Connection(target=child, kind=ConnectionType.contains_diagram),
        Connection(
            target=DiagramRef(identifier="later-child"), kind=ConnectionType.contains_diagram
        ),
        Connection(target=ManifestRef(identifier="later-block")),
    ],
)
later = Manifest(identifier="later-block", title="Later Block")
later_forge = Forge(identifier="Later Forge")
later-child = Diagram(title="Later Display Name")
by_query = Diagram(query=Diagram.Query(title="API"))
explicit = Diagram(manifests=[api])
"""
    )
    records = cast("list[dict]", run_manifest_file(path))
    blocks = {record["variable_name"]: record[record["kind"]] for record in records}
    api = blocks["api"]
    assert api["forges"] == ["Tools", "Later Forge"]
    assert [edge["target"] for edge in api["connections"]] == [
        "child",
        "later-child",
        "Later Block",
    ]
    assert api == blocks["by_query"]["manifests"][0] == blocks["explicit"]["manifests"][0]


@pytest.mark.parametrize(
    ("declaration", "message"),
    [
        (
            'forges=[ForgeRef(identifier="Missing")]',
            "Block 'API' references unknown forge 'Missing'",
        ),
        ('forges=[Forge(identifier="Private")]', "Block 'API' references unknown forge 'Private'"),
        (
            'connections=[Connection(target=ManifestRef(identifier="Missing"))]',
            "Block 'API' references unknown manifest 'Missing'",
        ),
        (
            'connections=[Connection(target=DiagramRef(identifier="missing"), kind=kind)]',
            "Block 'API' references unknown diagram 'missing'",
        ),
        (
            'connections=[Connection(target=Diagram(title="Hidden"), kind=kind)]',
            "Block 'API' needs one public binding for diagram 'Hidden'",
        ),
        (
            "connections=[Connection(target=alias, kind=kind)]",
            "Block 'API' needs one public binding for diagram 'Ambiguous'",
        ),
    ],
)
def test_unresolved_reference_names_inline_declaring_block(
    tmp_path: Path, declaration: str, message: str
) -> None:
    """Document export reports unresolved references even inside an inline diagram block."""
    path = tmp_path / "index.scry"
    path.write_text(
        "from scryr import (Connection, ConnectionType, Diagram, DiagramRef, Forge, ForgeRef, "
        "Manifest, ManifestRef)\n"
        "kind = ConnectionType.contains_diagram\n"
        'alias = other = Diagram(title="Ambiguous")\n'
        f'main = Diagram(manifests=[Manifest(title="API", {declaration})])\n'
    )
    with pytest.raises(ValueError, match=message):
        run_manifest_file(path)


def test_diagram_reference_requires_diagram_connection_kind() -> None:
    """Only containment connections can target a diagram."""
    with pytest.raises(ValidationError, match=r"requires ConnectionType\.contains_diagram"):
        Connection(target=DiagramRef(identifier="child"))
    with pytest.raises(ValidationError, match=r"requires ConnectionType\.contains_diagram"):
        Connection(target=Diagram(title="Child"))


@pytest.mark.parametrize(
    ("declaration", "expected"),
    [
        ('Connection(target="API")', "connection target"),
        ('Connection(target="details", kind=ConnectionType.contains_diagram)', "connection target"),
        ('Manifest(forges=["Tools"])', "ForgeRef"),
        ('JUnitVerification(report_path="report.xml", connection="API")', "ManifestRef"),
    ],
)
def test_raw_authoring_references_are_rejected(
    tmp_path: Path, declaration: str, expected: str
) -> None:
    """Python declarations require objects or explicit typed references."""
    path = tmp_path / "index.scry"
    path.write_text(
        "from scryr import Connection, ConnectionType, JUnitVerification, Manifest\n"
        f"invalid = {declaration}\n"
    )
    with pytest.raises(TypeError, match=expected):
        run_manifest_file(path)


def test_wire_names_hydrate_typed_references() -> None:
    """Both Pydantic wire readers preserve identifiers and compact connection shapes."""
    wire = {
        "name": "Worker",
        "forges": ["Tools"],
        "connections": [
            {"target": "API"},
            {"target": "detail", "kind": "contains_diagram"},
        ],
    }
    for block in (Manifest.model_validate(wire), Manifest.model_validate_json(json.dumps(wire))):
        assert block.forges == [ForgeRef(identifier="Tools")]
        manifest, diagram = [
            edge.target for edge in block.connections if isinstance(edge, Connection)
        ]
        assert isinstance(manifest, ManifestRef)
        assert manifest.identifier == "API"
        assert isinstance(diagram, DiagramRef)
        assert diagram.identifier == "detail"
        assert block.to_dict()["forges"] == wire["forges"]
        assert [edge["target"] for edge in block.to_dict()["connections"]] == ["API", "detail"]
