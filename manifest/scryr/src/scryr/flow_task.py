"""Resolve Python file signatures and prepare standalone guest code."""

import ast
import inspect
import textwrap
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, get_args, get_origin, get_type_hints

from pydantic import BaseModel, ConfigDict, field_validator

from .collectors import ReportPath  # noqa: TC001 - Pydantic resolves this at runtime

if TYPE_CHECKING:
    from collections.abc import Callable


class ReportFormat(StrEnum):
    """File formats accepted by the local report integrations."""

    file = "file"
    junit = "junit"
    health = "health"
    trivy = "trivy"
    sarif = "sarif"
    cyclonedx = "cyclonedx"
    spdx = "spdx"
    settings = "settings"


class FlowFile(BaseModel):
    """A regular file relative to the entrypoint or the guest workspace."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    path: ReportPath
    format: ReportFormat = ReportFormat.file

    @field_validator("path")
    @classmethod
    def _check_path(cls, path: str) -> str:
        if ":" in path or any(part in {"", ".", ".."} for part in path.split("/")):
            msg = "Use a normalized relative file path"
            raise ValueError(msg)
        if path.split("/", maxsplit=1)[0].casefold() in {"mise.toml", ".scryr", ".scryr-task.py"}:
            msg = "Generated Flow files and Scryr state are reserved"
            raise ValueError(msg)
        return path


@dataclass(frozen=True)
class TaskPlan:
    """Files and Python source derived together from a task."""

    name: str
    inputs: list[FlowFile]
    outputs: list[FlowFile]
    script: str


def _file(annotation: object, label: str) -> tuple[object, FlowFile]:
    args = get_args(annotation)
    if (
        get_origin(annotation) is not Annotated
        or len(args) != 2
        or args[0] not in (bytes, Path)
        or not isinstance(args[1], FlowFile)
    ):
        msg = f"{label} must be Annotated[bytes, FlowFile(...)] or Annotated[Path, FlowFile(...)]"
        raise ValueError(msg)
    return args[0], args[1]


def _source(task: Callable[..., object]) -> ast.FunctionDef:
    """Ship only the function body and signature, without manifest-time annotations."""
    if not inspect.isfunction(task) or task.__closure__:
        msg = "Flow task must be a self-contained Python function without captured variables"
        raise ValueError(msg)
    try:
        source = textwrap.dedent(inspect.getsource(task))
    except (OSError, TypeError) as error:
        msg = "Flow task requires readable Python source"
        raise ValueError(msg) from error
    function = ast.parse(source).body[0]
    if not isinstance(function, ast.FunctionDef) or inspect.isgeneratorfunction(task):
        msg = "Use a synchronous def for a Flow task"
        raise ValueError(msg)
    # The declaration runs only in the manifest. The guest needs the bare function.
    match function.decorator_list:
        case [ast.Call(func=ast.Attribute(value=ast.Name(id="Flow"), attr="define"))]:
            function.decorator_list.clear()
        case []:
            pass
        case _:
            msg = "Only @Flow.define(...) is supported on a Flow task"
            raise ValueError(msg)
    function.returns = None
    for param in [*function.args.posonlyargs, *function.args.args, *function.args.kwonlyargs]:
        param.annotation = None
    return function


def plan_task(task: Callable[..., object]) -> TaskPlan:
    """Read a task signature without invoking the function on the host."""
    function = _source(task)
    hints = get_type_hints(task, include_extras=True)
    inputs = []
    arguments = []
    for name, param in inspect.signature(task).parameters.items():
        if (
            param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD)
            or param.default is not param.empty
        ):
            msg = "Flow parameters must be required individual files"
            raise ValueError(msg)
        kind, file = _file(hints.get(name), name)
        inputs.append(file)
        argument = f"Path({file.path!r})"
        if kind is bytes:
            argument += ".read_bytes()"
        if param.kind == param.KEYWORD_ONLY:
            argument = f"{name}={argument}"
        arguments.append(argument)

    result = hints.get("return")
    multiple = get_origin(result) is tuple
    returns = get_args(result) if multiple else (result,)
    if not returns:
        msg = "A Flow must return at least one file"
        raise ValueError(msg)
    call = f"{function.name}({', '.join(arguments)})"
    lines = ["from pathlib import Path", ast.unparse(function), f"_result = {call}"]
    if multiple:
        lines.extend(
            [
                f"if not isinstance(_result, tuple) or len(_result) != {len(returns)}:",
                f"    raise TypeError('Expected a tuple of {len(returns)} Flow outputs')",
            ]
        )
    outputs = []
    for index, annotation in enumerate(returns):
        kind, file = _file(annotation, "return")
        outputs.append(file)
        value = f"_result[{index}]" if multiple else "_result"
        lines.append(f"_target = Path({file.path!r})")
        if kind is bytes:
            lines.extend(
                [
                    f"if not isinstance({value}, bytes):",
                    "    raise TypeError(f'Expected bytes for {_target}')",
                    "_target.parent.mkdir(parents=True, exist_ok=True)",
                    f"_target.write_bytes({value})",
                ]
            )
        else:
            lines.extend(
                [
                    f"if {value} != _target:",
                    "    raise ValueError(f'Expected returned path {_target}')",
                ]
            )
    return TaskPlan(function.name, inputs, outputs, "\n".join(lines) + "\n")


def node_task(suite: str) -> Callable[[Path], bytes]:
    """Bind a test suite path to the reusable Node task signature."""

    def run_node(
        test: Annotated[Path, FlowFile(path=suite)],
    ) -> Annotated[bytes, FlowFile(path="tests.xml", format=ReportFormat.junit)]:
        import subprocess

        result = subprocess.run(  # noqa: S603
            ["node", "--test", "--test-reporter=junit", f"./{test}"],  # noqa: S607
            stdout=subprocess.PIPE,
            check=False,
        )
        if not result.stdout:
            result.check_returncode()
        return result.stdout

    return run_node
