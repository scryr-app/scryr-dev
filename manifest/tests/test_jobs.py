"""Collector DAG planning is separate from worker execution."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from scryr import JUnitCollector
from scryr.jobs import JUnitReport, dag, output
from scryr.jobs.plan import compile_plan, load_manifest

SAMPLE = Path(__file__).parent / "samples/web-ci/index.scry"
COLLECTOR = "web-integration"


def test_graph() -> None:
    """Planning is repeatable without launching Node or creating outputs."""
    namespace = load_manifest(SAMPLE)
    plan = compile_plan(namespace, COLLECTOR)
    assert plan == compile_plan(load_manifest(SAMPLE), COLLECTOR)
    build, api, health, merge = plan["nodes"]
    assert [n["cache"] for n in plan["nodes"]] == ["auto", "never", "never", "never"]
    for branch in (api, health):
        assert branch["inputs"]["my_web_service_build"] == {"node": build["id"]}
    assert api["id"] != health["id"]
    assert merge["inputs"] == {"api": {"node": api["id"]}, "health": {"node": health["id"]}}
    assert merge["id"] == plan["root"]
    assert str(SAMPLE.parent) not in json.dumps(plan)
    suite = namespace["web"].collectors[0]
    assert suite.model_dump(mode="json")["job"] == "web_ci"
    assert JUnitCollector.model_validate_json(suite.model_dump_json()) == suite


def test_explicit_job_and_path() -> None:
    """A job is an alternative to a pre-existing report."""

    @dag
    def pipeline() -> JUnitReport:
        raise AssertionError

    with pytest.raises(ValidationError, match="either job or report_path"):
        JUnitCollector(identifier="suite", job=pipeline, report_path="old.xml")


@pytest.mark.parametrize(
    ("before", "after", "match"),
    [
        (
            'build, source("tests/health.test.mjs")',
            'api, source("tests/health.test.mjs")',
            "my_web_service_build",
        ),
        ('source("web/server.ts")', 'source("../outside")', "relative file path"),
        ("return merge_junit(api=api, health=health)", "return web_ci()", "recursive"),
        ("return merge_junit(api=api, health=health)", "return build", "expected a JUnitReport"),
        (
            "return merge_junit(api=api, health=health)",
            "if health: return api",
            "unsupported statement",
        ),
        ("path: FilePath", "path", "build_my_web_service.path"),
        (
            "build = build_my_web_service",
            "build = build\n    build = build_my_web_service",
            "cyclic",
        ),
    ],
)
def test_invalid_graph(tmp_path: Path, before: str, after: str, match: str) -> None:
    """Graph errors include a manifest line and the failing expression or port."""
    path = tmp_path / "index.scry"
    path.write_text(SAMPLE.read_text().replace(before, after))
    with pytest.raises(ValueError, match=rf"index.scry:\d+: .*{match}"):
        compile_plan(load_manifest(path), COLLECTOR)


def test_fields_and_defaults(tmp_path: Path) -> None:
    """Selections bind one named edge, with forward references and scalar defaults."""
    text = (
        SAMPLE.read_text()
        .replace(
            "@dag",
            """
from pydantic import BaseModel
@job(vm=linux)
def pack(item:NodeBuildSrc, level:int=2) -> "Bundle":
    raise AssertionError

class Bundle(BaseModel, frozen=True):
    server:NodeBuildSrc
    assets:NodeBuildSrc

@dag""",
        )
        .replace(
            "api = start_integration_tests(build,",
            "bundle = pack(build)\n    api = start_integration_tests(bundle.server,",
        )
    )
    path = tmp_path / "index.scry"
    path.write_text(text)
    _, pack, api, _, _ = compile_plan(load_manifest(path), COLLECTOR)["nodes"]
    assert pack["inputs"]["level"] == {"value": 2}
    assert api["inputs"]["my_web_service_build"] == {"node": pack["id"], "field": "server"}


def test_worker_outputs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """SDK output helpers reject reuse and paths outside the worker scratch space."""
    monkeypatch.setenv("SCRYR_JOB_OUTPUT", str(tmp_path))
    assert output.directory("dist") == tmp_path / "dist"
    with pytest.raises(ValueError, match="fresh"):
        output.file("dist")
    with pytest.raises(ValueError, match="relative"):
        output.file("../outside")
