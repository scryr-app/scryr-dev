"""Exercise typed execution plans through the public SDK and manifest adapter."""

from pathlib import Path
from types import ModuleType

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
        Flow.model_validate({**preset.flow.model_dump(), "image": image})
    with pytest.raises(ValidationError, match="image"):
        Collector.node_tests(identifier="unit", suite="tests/cart.mjs", image="   ")
    block = Manifest(identifier="cart", title="Cart", collectors=[preset])
    vars(module)["cart"] = block
    assert block.collectors == [JUnitCollector(identifier="unit", report_path="tests.xml")]
    assert any(item["kind"] == "flow" for item in emit_scryr_values(module))
    with pytest.raises(ValidationError, match="typed Flow output"):
        Collector(flow=preset.flow, integration=JUnitCollector(identifier="other", report_path="x"))


@pytest.mark.parametrize(
    "path", ["../escape", "/absolute/input", "mise.toml", ".scryr/file", "a//b"]
)
def test_invalid_paths(path: str) -> None:
    """Keep the workspace and its generated configuration isolated."""
    with pytest.raises(ValidationError):
        FlowFile(path=path)


def test_flow_contract() -> None:
    """Reject unknown tasks and output paths which overlap the input snapshot."""
    forge = Forge(identifier="node", tasks={"test": "node --test"})
    item = FlowFile(path="suite.mjs")
    with pytest.raises(ValidationError, match="declared Forge task"):
        Flow(identifier="test", forge=forge, task="missing", outputs=[item])
    with pytest.raises(ValidationError, match="distinct"):
        Flow(identifier="test", forge=forge, task="test", inputs=[item], outputs=[item])
