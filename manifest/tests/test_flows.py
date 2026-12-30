"""Exercise typed execution plans through the public SDK and manifest adapter."""

from pathlib import Path
from types import ModuleType
from typing import Annotated

import pytest
from pydantic import ValidationError

from scryr import (
    Collector,
    Flow,
    FlowFile,
    Forge,
    JUnitCollector,
    Manifest,
    emit_scryr_values,
    run_manifest_file,
)


def test_complete_flow_example() -> None:
    """The CLI receives the runnable task and the report wire format stays provider-specific."""
    example = Path(__file__).parents[1] / "examples/flows/index.scry"
    records = run_manifest_file(example, "--json")
    assert isinstance(records, list)
    flow = next(item["flow"] for item in records if item["kind"] == "flow")
    assert isinstance(flow, dict)
    assert flow["task"] == "test_cart"
    assert "@Flow.define" not in str(flow["script"])
    assert flow["inputs"] == [{"path": "cart.test.mjs", "format": "file"}]
    assert "image" not in flow
    forge = flow["forge"]
    assert isinstance(forge, dict)
    assert forge["image"] == "ghcr.io/jdx/mise:2026.12.7-debian"
    assert flow["collectors"] == ["cart-junit"]
    assert flow["outputs"] == [{"path": "tests.xml", "format": "junit"}]


def test_node_preset() -> None:
    """Inline presets need no public Forge or Flow variable."""
    module = ModuleType("project")
    preset = Collector.node_tests(identifier="unit", suite="tests/cart.mjs")
    assert "image" not in preset.flow.forge.model_dump(mode="json")
    image = "registry.example:5000/ci/node@sha256:" + "a" * 64
    override = Collector.node_tests(identifier="unit", suite="tests/cart.mjs", image=image)
    assert override.flow.forge.image == image
    assert "image" not in override.flow.forge.to_mise_dict()
    with pytest.raises(ValidationError, match="extra_forbidden"):
        Flow.model_validate(
            {
                "identifier": "unit",
                "forge": preset.flow.forge,
                "task": preset.flow.task,
                "image": image,
            }
        )
    with pytest.raises(ValidationError, match="image"):
        Collector.node_tests(identifier="unit", suite="tests/cart.mjs", image="   ")
    block = Manifest(identifier="cart", title="Cart", collectors=[preset])
    vars(module)["cart"] = block
    assert block.collectors == [JUnitCollector(identifier="unit", report_path="tests.xml")]
    assert any(item["kind"] == "flow" for item in emit_scryr_values(module))
    with pytest.raises(ValidationError, match="typed Flow output"):
        Collector(flow=preset.flow, integration=JUnitCollector(identifier="other", report_path="x"))


@pytest.mark.parametrize(
    "path",
    ["../escape", "/absolute/input", "mise.toml", ".scryr/file", "a//b", ".SCRYR-TASK.py/data"],
)
def test_invalid_paths(path: str) -> None:
    """Keep the workspace and its generated configuration isolated."""
    with pytest.raises(ValidationError):
        FlowFile(path=path)


def _convert(
    source: Annotated[bytes, FlowFile(path="in/data.bin")],
    *,
    prefix: Annotated[Path, FlowFile(path="prefix.txt")],
) -> tuple[
    Annotated[bytes, FlowFile(path="out/data.bin")],
    Annotated[Path, FlowFile(path="size.txt")],
]:
    size = Path("size.txt")
    size.write_text(str(len(source)))
    return prefix.read_bytes() + source, size


def test_function_files(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Plan without reading inputs, then execute the script with only staged files."""
    monkeypatch.chdir(tmp_path)
    flow = Flow(identifier="convert", forge=Forge(identifier="tools"), task=_convert)
    assert flow.task is _convert
    assert [file.path for file in flow.inputs] == ["in/data.bin", "prefix.txt"]
    assert [file.path for file in flow.outputs] == ["out/data.bin", "size.txt"]
    (tmp_path / "in").mkdir()
    (tmp_path / "in/data.bin").write_bytes(b"\x00\xff")
    (tmp_path / "prefix.txt").write_bytes(b"start")
    exec(flow.script, {})
    assert (tmp_path / "out/data.bin").read_bytes() == b"start\x00\xff"
    assert (tmp_path / "size.txt").read_text() == "2"


def test_flow_contract() -> None:
    """Reject ambiguous task ownership, untyped files and overlapping paths."""
    forge = Forge(identifier="node")

    def invalid(data: str) -> str:
        return data

    def overlap(
        data: Annotated[bytes, FlowFile(path="data")],
    ) -> Annotated[bytes, FlowFile(path="DATA")]:
        return data

    with pytest.raises(ValidationError, match="no tasks"):
        Flow(
            identifier="test", forge=Forge(identifier="node", tasks={"test": "abc"}), task=_convert
        )
    with pytest.raises(ValidationError, match="Annotated"):
        Flow(identifier="test", forge=forge, task=invalid)
    with pytest.raises(ValidationError, match="distinct"):
        Flow(identifier="test", forge=forge, task=overlap)


def test_wrong_return(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject a returned file that differs from the promised output."""

    def wrong() -> Annotated[Path, FlowFile(path="report.xml")]:
        return Path("other.xml")

    monkeypatch.chdir(tmp_path)
    flow = Flow(identifier="wrong", forge=Forge(identifier="tools"), task=wrong)
    with pytest.raises(ValueError, match=r"report.xml"):
        exec(flow.script, {})


def test_inline_flow(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The decorator binds the original function and stays out of the guest."""

    @Flow.define(identifier="uppercase", forge=Forge(identifier="python"))
    def uppercase(
        text: Annotated[bytes, FlowFile(path="message.txt")],
    ) -> Annotated[bytes, FlowFile(path="out/message.txt")]:
        return text.upper()

    assert uppercase.task(b"hello") == b"HELLO"
    monkeypatch.chdir(tmp_path)
    (tmp_path / "message.txt").write_bytes(b"hello")
    exec(uppercase.script, {})
    assert (tmp_path / "out/message.txt").read_bytes() == b"HELLO"
