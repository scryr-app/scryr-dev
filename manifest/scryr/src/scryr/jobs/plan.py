"""Compile trusted, single-file collector graphs without evaluating DAG bodies."""

import ast
import hashlib
import inspect
import json
import sys
from pathlib import Path
from typing import Any, NamedTuple, NoReturn, get_type_hints

from pydantic import BaseModel

from scryr import JUnitCollector, Manifest
from scryr.jobs import Job, JUnitReport, source
from scryr.runtime import load_manifest_module, normalize_scry_source


class Port(NamedTuple):
    """Static type and wire binding of an expression."""

    kind: type
    binding: dict[str, object]


def load_manifest(path: Path) -> dict[str, Any]:
    """Load trusted declarations using the normal Scryr importer."""
    return vars(load_manifest_module(path))


class Compiler:
    """Build a topologically ordered plan for one collector."""

    def __init__(self, namespace: dict[str, Any]) -> None:
        """Parse the supplied entrypoint once."""
        self.namespace = namespace
        self.path = Path(namespace["__file__"])
        tree = ast.parse(normalize_scry_source(self.path.read_text()), filename=str(self.path))
        self.definitions: dict[str, ast.FunctionDef] = {}
        for stmt in tree.body:
            if isinstance(stmt, ast.FunctionDef):
                if stmt.name in self.definitions:
                    self.error(stmt, f"duplicate function {stmt.name}")
                self.definitions[stmt.name] = stmt
        self.locals: dict[str, Port] = {}
        self.nodes: list[dict[str, Any]] = []
        self.forges: dict[str, object] = {}
        self.calls: dict[str, int] = {}

    def error(self, node: ast.expr | ast.stmt, message: str) -> NoReturn:
        """Report a source location without exposing host paths."""
        msg = f"{self.path.name}:{node.lineno}: {message}"
        raise ValueError(msg)

    def expression(self, node: ast.expr) -> Port:
        """Resolve an expression into a typed port."""
        if isinstance(node, ast.Name):
            if node.id not in self.locals:
                self.error(node, f"unknown or cyclic reference {node.id}")
            return self.locals[node.id]
        if isinstance(node, ast.Attribute):
            port = self.expression(node.value)
            if (
                "node" not in port.binding
                or "field" in port.binding
                or not issubclass(port.kind, BaseModel)
                or node.attr not in port.kind.model_fields
            ):
                self.error(node, f"invalid field {node.attr}")
            field = port.kind.model_fields[node.attr].annotation
            if not isinstance(field, type):
                self.error(node, f"invalid field type for {node.attr}")
            return Port(field, {**port.binding, "field": node.attr})
        if isinstance(node, ast.Constant) and isinstance(node.value, (str, bool, int, float)):
            return Port(type(node.value), {"value": node.value})
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Name):
            self.error(node, "unsupported DAG expression")
        name = node.func.id
        function = self.namespace.get(name)
        if function is source:
            if (
                len(node.args) != 1
                or node.keywords
                or not isinstance(node.args[0], ast.Constant)
                or not isinstance(node.args[0].value, str)
            ):
                self.error(node, "source requires a literal relative path")
            try:
                return Port(Path, {"source": source(node.args[0].value).as_posix()})
            except ValueError as exc:
                self.error(node, str(exc))
        return self._job(node, name)

    def _job(self, node: ast.Call, name: str) -> Port:
        function = self.namespace.get(name)
        metadata = getattr(function, "__scryr_job__", None)
        if not callable(function) or not isinstance(metadata, Job) or name not in self.definitions:
            self.error(node, f"{name} must be a local @job; recursive DAGs are unsupported")
        args = [self.expression(arg) for arg in node.args]
        kwargs: dict[str, Port] = {}
        for kw in node.keywords:
            if kw.arg is None or kw.arg in kwargs:
                self.error(node, "invalid keyword")
            kwargs[kw.arg] = self.expression(kw.value)
        signature = inspect.signature(function)
        try:
            bound = signature.bind(*args, **kwargs)
            hints = get_type_hints(function)
        except (NameError, TypeError) as exc:
            self.error(node, f"{name}: {exc}")
        inputs = {}
        for key, param in signature.parameters.items():
            if param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD, param.POSITIONAL_ONLY):
                self.error(node, f"{name}.{key}: expected a named port")
            kind = hints.get(key)
            port = bound.arguments.get(key, Port(type(param.default), {"value": param.default}))
            if (
                not isinstance(kind, type)
                or kind is Any
                or not issubclass(kind, (str, int, float, bool, BaseModel, Path))
                or (
                    kind is not port.kind
                    and not (issubclass(kind, BaseModel) and issubclass(port.kind, kind))
                )
                or ("value" in port.binding and kind not in (str, int, float, bool))
            ):
                self.error(node, f"{name}.{key}: expected {kind}, got {port.kind}")
            inputs[key] = port.binding
        result = hints.get("return")
        if (
            not isinstance(result, type)
            or not issubclass(result, BaseModel)
            or not result.model_config.get("frozen")
        ):
            self.error(node, f"{name}: expected frozen result model")
        vm = metadata.vm
        forge = str(vm.forge.identifier)
        tools = vm.forge.to_mise_dict()
        if self.forges.setdefault(forge, tools) != tools:
            self.error(node, f"conflicting Forge {forge}")
        self.calls[name] = self.calls.get(name, 0) + 1
        identifier = f"{name}-{self.calls[name]}"
        digest, cacheable = self.fingerprint(name)
        self.nodes.append(
            {
                "id": identifier,
                "function": name,
                "inputs": inputs,
                "output": result.__name__,
                "schema": result.model_json_schema(),
                "cache": metadata.cache.value if cacheable else "never",
                "fingerprint": digest,
                "vm": {
                    "forge": forge,
                    "cpus": vm.cpus,
                    "memory_mib": vm.memory_mib,
                    "timeout_seconds": vm.timeout_seconds,
                    "network": vm.network.value,
                    "base": vm.base,
                },
            }
        )
        return Port(result, {"node": identifier})

    def fingerprint(self, name: str) -> tuple[str, bool]:
        """Hash referenced code and scalar constants, excluding unrelated edits."""
        seen = set()
        pending = [name]
        parts = []
        safe = True
        while pending:
            symbol = pending.pop()
            if symbol in seen:
                continue
            seen.add(symbol)
            definition = self.definitions[symbol]
            parts.append(ast.dump(definition))
            for expr in ast.walk(definition):
                if isinstance(expr, ast.Name) and isinstance(expr.ctx, ast.Load):
                    key = expr.id
                    if key in self.definitions:
                        pending.append(key)
                    elif key in self.namespace:
                        obj = self.namespace[key]
                        if isinstance(obj, (str, int, float, bool)):
                            parts.append(repr((key, obj)))
                        elif not (
                            inspect.isclass(obj)
                            or getattr(obj, "__module__", "").startswith("scryr")
                        ):
                            safe = False
                    elif key in {"open", "eval", "exec", "__import__", "globals", "locals"}:
                        safe = False
                elif isinstance(expr, (ast.Import, ast.ImportFrom)):
                    safe = False
        return hashlib.sha256("\n".join(parts).encode()).hexdigest(), safe

    def compile(self, name: str) -> str:
        """Compile assignments followed by one terminal report expression."""
        if name not in self.definitions:
            msg = f"missing DAG {name}"
            raise ValueError(msg)
        fn = self.definitions[name]
        for stmt in fn.body:
            if (
                isinstance(stmt, ast.Expr)
                and stmt is fn.body[0]
                and isinstance(stmt.value, ast.Constant)
            ):
                continue
            if (
                isinstance(stmt, ast.Assign)
                and len(stmt.targets) == 1
                and isinstance(stmt.targets[0], ast.Name)
            ):
                key = stmt.targets[0].id
                if key in self.locals:
                    self.error(stmt, f"duplicate assignment {key}")
                self.locals[key] = self.expression(stmt.value)
            elif isinstance(stmt, ast.Return) and stmt.value and stmt is fn.body[-1]:
                terminal = self.expression(stmt.value)
                if terminal.kind is not JUnitReport or "field" in terminal.binding:
                    self.error(stmt, "expected a JUnitReport job")
                return str(terminal.binding["node"])
            else:
                self.error(stmt, "unsupported statement in DAG")
        self.error(fn, "missing DAG return")
        return None


def compile_plan(namespace: dict[str, Any], collector: str) -> dict[str, Any]:
    """Return a JSON-compatible plan with no guest execution or filesystem staging."""
    matches = [
        (str(item.identifier), entry.job.name)
        for item in namespace.values()
        if isinstance(item, Manifest)
        for entry in item.collectors
        if isinstance(entry, JUnitCollector) and entry.identifier == collector and entry.job
    ]
    if len(matches) != 1:
        msg = f"expected one job-backed JUnit collector named {collector}"
        raise ValueError(msg)
    manifest, name = matches[0]
    compiler = Compiler(namespace)
    root = compiler.compile(name)
    return {
        "version": 1,
        "manifest": manifest,
        "collector": collector,
        "root": root,
        "nodes": compiler.nodes,
        "forges": compiler.forges,
    }


def main() -> None:
    """Validate host sources before handing the plan to the scheduler."""
    path = Path(sys.argv[1]).resolve()
    plan = compile_plan(load_manifest(path), sys.argv[2])
    for node in plan["nodes"]:
        for key, binding in node["inputs"].items():
            if "source" in binding:
                file = path.parent / binding["source"]
                if not file.is_file() or file.resolve() != file:
                    msg = f"{node['id']}.{key}: missing or unsafe source {binding['source']}"
                    raise ValueError(msg)
    sys.stdout.write(json.dumps(plan, sort_keys=True) + "\n")


if __name__ == "__main__":
    main()
