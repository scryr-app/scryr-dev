"""Runtime helpers for loading and serializing Scryr manifest files."""

from __future__ import annotations

import contextlib
import hashlib
import importlib.abc
import importlib.machinery
import importlib.util
import inspect
import io
import json
import os
import re
import sys
from contextvars import ContextVar
from pathlib import Path
from threading import RLock
from types import CodeType, UnionType
from typing import TYPE_CHECKING, Any, Union, cast, get_args, get_origin

from scryr.environment import Environment
from scryr.manifest import Connection, Diagram, Flow, Forge, Manifest
from scryr.references import DiagramRef, DocumentReferences, ForgeRef, ManifestRef

if TYPE_CHECKING:
    from collections.abc import Generator, Iterator, Sequence
    from types import ModuleType

ManifestJsonObject = dict[str, object]
ForgeJsonObject = dict[str, object]
DiagramJsonObject = dict[str, object]
ManifestValueRecord = dict[str, str | ManifestJsonObject]
ForgeValueRecord = dict[str, str | ForgeJsonObject]
DiagramValueRecord = dict[str, str | DiagramJsonObject]
ScryrValueRecord = ManifestValueRecord | ForgeValueRecord | DiagramValueRecord
FieldTypeMetadata = dict[str, str]
ManifestTypeRecord = dict[str, str | dict[str, FieldTypeMetadata]]
ManifestSchema = dict[str, object]
ManifestPayload = ManifestSchema | list[ScryrValueRecord] | list[ManifestTypeRecord]
SCRY_SUFFIX = ".scry"
SCRYR_VARIABLE_ALIASES_NAME = "__scryr_variable_aliases__"
SCRYR_ENVIRONMENT_NAME = "__scryr_environment__"
SCRY_TOP_LEVEL_CONSTRUCTORS = ("Diagram", "Forge", "Manifest")
SCRY_HYPHENATED_ASSIGNMENT = re.compile(
    rf"^(?P<name>[A-Za-z0-9_][A-Za-z0-9_-]*-[A-Za-z0-9_-]*)"
    rf"(?P<assignment>\s*(?::[^=]+)?=\s*)"
    rf"(?P<constructor>{'|'.join(SCRY_TOP_LEVEL_CONSTRUCTORS)})"
    rf"(?P<rest>\s*\(.*)$",
)
_ACTIVE_ENVIRONMENT: ContextVar[Environment | None] = ContextVar(
    "_ACTIVE_ENVIRONMENT", default=None
)
_MANIFEST_LOAD_LOCK = RLock()


def _selected_environment() -> Environment | None:
    """Return the explicit deployment in effect for the current execution."""
    active = _ACTIVE_ENVIRONMENT.get()
    if active is not None:
        return active
    configured = os.getenv("SCRYR_DEPLOYMENT")
    if configured is None:
        return None
    try:
        return Environment(configured)
    except ValueError as exc:
        msg = "SCRYR_DEPLOYMENT must be local, dev, staging, qa, or prod"
        raise ValueError(msg) from exc


def current_environment() -> Environment:
    """Return the deployment selected for this manifest, defaulting to development."""
    return _selected_environment() or Environment.DEV


class ScrySourceLoader(importlib.machinery.SourceFileLoader):
    """Load Python-syntax Scryr manifest modules from `.scry` files."""

    def source_to_code(
        self,
        data: Any,  # noqa: ANN401 - matches the broad stdlib loader override.
        path: Any,  # noqa: ANN401 - matches the broad stdlib loader override.
        *,
        _optimize: int = -1,
    ) -> CodeType:
        """Compile `.scry` source after applying Scryr syntax conveniences."""
        if Path(str(path)).suffix == SCRY_SUFFIX and isinstance(data, bytes | str):
            source = importlib.util.decode_source(data) if isinstance(data, bytes) else data
            data = normalize_scry_source(source)
        return super().source_to_code(data, path, _optimize=_optimize)


def normalize_scry_source(source: str) -> str:
    """Rewrite Scryr-only top-level assignment conveniences into Python syntax."""
    aliases: dict[str, str] = {}
    lines: list[str] = []

    for line_number, line in enumerate(source.splitlines(keepends=True), start=1):
        match = SCRY_HYPHENATED_ASSIGNMENT.match(line)
        if match is None:
            lines.append(line)
            continue

        declared_name = match.group("name")
        python_name = f"scryr_scry_{line_number}_{python_identifier_from_scry_name(declared_name)}"
        aliases[python_name] = declared_name
        line_ending = "\r\n" if line.endswith("\r\n") else "\n" if line.endswith("\n") else ""
        rest = match.group("rest").removesuffix("\r")
        lines.append(
            f"{python_name}"
            f"{match.group('assignment')}"
            f"{match.group('constructor')}"
            f"{rest}"
            f"{line_ending}"
        )

    if aliases:
        lines.append(f"\n{SCRYR_VARIABLE_ALIASES_NAME} = {aliases!r}\n")

    return "".join(lines)


def python_identifier_from_scry_name(value: str) -> str:
    """Return a valid Python identifier fragment for a `.scry` declaration name."""
    output = []
    for character in value:
        if character == "_" or (character.isascii() and character.isalnum()):
            output.append(character)
        elif not output or output[-1] != "_":
            output.append("_")

    while output and output[-1] == "_":
        output.pop()

    return "".join(output) or "value"


class ScryPathFinder(importlib.abc.MetaPathFinder):
    """Resolve top-level Scryr manifest imports from configured source roots."""

    def __init__(self, source_roots: Sequence[Path]) -> None:
        """Create a finder that searches manifest-local roots for `.scry` files."""
        self.source_roots = tuple(source_roots)

    def find_spec(
        self,
        fullname: str,
        path: object | None = None,
        target: ModuleType | None = None,
    ) -> importlib.machinery.ModuleSpec | None:
        """Return an import spec for a `.scry` module when one exists."""
        del target
        search_paths = self._search_paths(path)
        module_parts = fullname.split(".")
        module_path = Path(*module_parts)

        for root in search_paths:
            module_file = root / module_path.with_suffix(SCRY_SUFFIX)
            if module_file.is_file():
                loader = ScrySourceLoader(fullname, str(module_file))
                return importlib.util.spec_from_file_location(fullname, module_file, loader=loader)

            package_file = root / module_path / f"__init__{SCRY_SUFFIX}"
            if package_file.is_file():
                loader = ScrySourceLoader(fullname, str(package_file))
                return importlib.util.spec_from_file_location(
                    fullname,
                    package_file,
                    loader=loader,
                    submodule_search_locations=[str(package_file.parent)],
                )

        return None

    def _search_paths(self, path: object | None) -> tuple[Path, ...]:
        if path is None:
            return self.source_roots
        if not isinstance(path, list):
            return self.source_roots
        paths = [Path(item) for item in path if isinstance(item, str)]
        paths.extend(self.source_roots)
        return tuple(dict.fromkeys(paths))


def _manifest_local_modules(
    source_roots: Sequence[Path], *, entry_module: str
) -> dict[str, ModuleType]:
    """Find cached source modules importable directly from a manifest's roots."""
    local_modules = {}
    for name, module in sys.modules.copy().items():
        # Pyodide also caches JavaScript proxies without a module namespace.
        if name == entry_module or not inspect.ismodule(module):
            continue
        origin = vars(module).get("__file__")
        if not isinstance(origin, str):
            continue
        source = Path(origin)
        if source.suffix not in {".py", SCRY_SUFFIX}:
            continue
        relative = Path(*name.split("."))
        module_paths = (relative.with_suffix(source.suffix), relative / f"__init__{source.suffix}")
        if any(source == root / path for root in source_roots for path in module_paths):
            local_modules[name] = module
    return local_modules


@contextlib.contextmanager
def _isolated_manifest_imports(source_roots: Sequence[Path], entry_module: str) -> Generator[None]:
    """Re-evaluate project helpers per deployment and retain the existing dependency cache."""
    cached = _manifest_local_modules(source_roots, entry_module=entry_module)
    for name in cached:
        sys.modules.pop(name, None)
    try:
        yield
    finally:
        for name in _manifest_local_modules(source_roots, entry_module=entry_module):
            sys.modules.pop(name, None)
        sys.modules.update(cached)


@contextlib.contextmanager
def manifest_import_context(entry_file: Path, *, isolate_for: str | None = None) -> Generator[None]:
    """Temporarily enable manifest-local Python and `.scry` imports."""
    source_roots = tuple(dict.fromkeys(root.resolve() for root in (entry_file.parent, Path.cwd())))
    finder = ScryPathFinder(source_roots)
    sys.meta_path.insert(0, finder)
    inserted_paths: list[str] = []

    for root in reversed(source_roots):
        root_text = str(root)
        if root_text in sys.path:
            continue
        sys.path.insert(0, root_text)
        inserted_paths.append(root_text)

    isolated = (
        _isolated_manifest_imports(source_roots, isolate_for)
        if isolate_for is not None
        else contextlib.nullcontext()
    )
    try:
        with isolated:
            yield
    finally:
        with contextlib.suppress(ValueError):
            sys.meta_path.remove(finder)
        for root_text in inserted_paths:
            with contextlib.suppress(ValueError):
                sys.path.remove(root_text)


def _module_name_for_path(manifest_file: Path) -> str:
    stem = manifest_file.stem
    if manifest_file.suffix != SCRY_SUFFIX:
        return stem
    digest = hashlib.sha256(str(manifest_file.resolve()).encode()).hexdigest()[:12]
    return f"_scryr_scry_{stem}_{digest}"


def _spec_from_manifest_path(
    manifest_file: Path,
    module_name: str | None,
) -> importlib.machinery.ModuleSpec | None:
    name = module_name or _module_name_for_path(manifest_file)
    if manifest_file.suffix == SCRY_SUFFIX:
        loader = ScrySourceLoader(name, str(manifest_file))
        return importlib.util.spec_from_file_location(name, manifest_file, loader=loader)
    return importlib.util.spec_from_file_location(name, manifest_file)


def _type_name(value: object) -> str:
    cls = type(value)
    if cls.__module__ == "builtins":
        return cls.__qualname__
    return f"{cls.__module__}.{cls.__qualname__}"


def _collection_annotation_name(origin: object, args: tuple[object, ...]) -> str | None:
    if origin is list:
        item = _annotation_type_name(args[0]) if args else "unknown"
        return f"list[{item}]"
    if origin is tuple:
        items = ", ".join(_annotation_type_name(arg) for arg in args) if args else ""
        return f"tuple[{items}]"
    if origin is set:
        item = _annotation_type_name(args[0]) if args else "unknown"
        return f"set[{item}]"
    if origin is dict:
        key = _annotation_type_name(args[0]) if len(args) > 0 else "unknown"
        value = _annotation_type_name(args[1]) if len(args) > 1 else "unknown"
        return f"dict[{key}, {value}]"
    return None


def _annotation_type_name(annotation: object) -> str:
    origin = get_origin(annotation)
    if origin is None:
        if annotation is None or annotation is type(None):
            result = "None"
        elif isinstance(annotation, str):
            result = annotation
        elif inspect.isclass(annotation):
            result = (
                annotation.__qualname__
                if annotation.__module__ == "builtins"
                else f"{annotation.__module__}.{annotation.__qualname__}"
            )
        else:
            result = str(annotation)
        return result

    args = get_args(annotation)

    if origin in (Union, UnionType):
        variants = sorted({_annotation_type_name(arg) for arg in args})
        return " | ".join(variants)

    collection_name = _collection_annotation_name(origin, args)
    if collection_name is not None:
        return collection_name

    if inspect.isclass(origin):
        name = (
            origin.__qualname__
            if origin.__module__ == "builtins"
            else f"{origin.__module__}.{origin.__qualname__}"
        )
    else:
        name = str(origin)

    if not args:
        return name
    args_rendered = ", ".join(_annotation_type_name(arg) for arg in args)
    return f"{name}[{args_rendered}]"


def _typed_empty_collection_name(origin: object, annotation: object, fallback: str) -> str:
    if annotation is not None and get_origin(annotation) is origin:
        args = get_args(annotation)
        if args:
            if origin is dict and len(args) == 2:
                return f"dict[{_annotation_type_name(args[0])}, {_annotation_type_name(args[1])}]"
            return f"{fallback}[{_annotation_type_name(args[0])}]"
    return f"{fallback}[unknown]" if origin is not dict else "dict[unknown, unknown]"


def _value_type_name(value: object, annotation: object) -> str:
    if isinstance(value, list):
        result = (
            f"list[{', '.join(sorted({_value_type_name(item, None) for item in value}))}]"
            if value
            else _typed_empty_collection_name(list, annotation, "list")
        )
    elif isinstance(value, tuple):
        result = (
            f"tuple[{', '.join(_value_type_name(item, None) for item in value)}]"
            if value
            else "tuple[]"
        )
    elif isinstance(value, set):
        result = (
            f"set[{', '.join(sorted({_value_type_name(item, None) for item in value}))}]"
            if value
            else _typed_empty_collection_name(set, annotation, "set")
        )
    elif isinstance(value, dict):
        result = (
            "dict["
            f"{', '.join(sorted({_value_type_name(key, None) for key in value}))}, "
            f"{', '.join(sorted({_value_type_name(val, None) for val in value.values()}))}]"
            if value
            else _typed_empty_collection_name(dict, annotation, "dict")
        )
    else:
        result = _type_name(value)
    return result


def load_module_from_path(
    py_file: str | Path,
    *,
    module_name: str | None = None,
    suppress_stdout: bool = True,
    environment: Environment | None = None,
) -> ModuleType:
    """Import a Python file as a module.

    Manifest files often print examples or diagnostics when run directly. Keep
    ``suppress_stdout`` enabled for library and CLI consumers that need clean
    JSON payloads. An explicit ``environment`` overrides ``SCRYR_DEPLOYMENT``.
    """
    manifest_file = Path(py_file).resolve()
    spec = _spec_from_manifest_path(manifest_file, module_name)
    if spec is None or spec.loader is None:
        msg = f"Unable to create import spec for {manifest_file}"
        raise ImportError(msg)

    module = importlib.util.module_from_spec(spec)
    selected_environment = environment or _selected_environment()
    with (
        _MANIFEST_LOAD_LOCK,
        _ACTIVE_ENVIRONMENT.set(selected_environment),
        manifest_import_context(
            manifest_file, isolate_for=spec.name if selected_environment is not None else None
        ),
        contextlib.redirect_stdout(io.StringIO()) if suppress_stdout else contextlib.nullcontext(),
    ):
        sys.modules[spec.name] = module
        spec.loader.exec_module(module)
    setattr(module, SCRYR_ENVIRONMENT_NAME, selected_environment)
    return module


def load_manifest_module(
    py_file: str | Path, *, environment: Environment | None = None
) -> ModuleType:
    """Import a manifest Python or `.scry` file and suppress stdout during execution."""
    return load_module_from_path(py_file, suppress_stdout=True, environment=environment)


def iter_manifest_objects(module: ModuleType) -> Iterator[tuple[str, Manifest]]:
    """Yield public ``Manifest`` instances defined in a loaded module."""
    for variable, obj in inspect.getmembers(module):
        if isinstance(obj, Manifest) and not variable.startswith("_"):
            yield variable, obj


def iter_forge_objects(module: ModuleType) -> Iterator[tuple[str, Forge]]:
    """Yield public ``Forge`` instances defined in a loaded module."""
    for variable, obj in inspect.getmembers(module):
        if isinstance(obj, Forge) and not variable.startswith("_"):
            yield variable, obj


def iter_diagram_objects(module: ModuleType) -> Iterator[tuple[str, Diagram]]:
    """Yield public ``Diagram`` instances defined in a loaded module."""
    for variable, obj in inspect.getmembers(module):
        if isinstance(obj, Diagram) and not variable.startswith("_"):
            yield variable, obj


def scryr_variable_name(module: ModuleType, python_variable: str) -> str:
    """Return the declared Scryr variable name for a module binding."""
    aliases = getattr(module, SCRYR_VARIABLE_ALIASES_NAME, {})
    if isinstance(aliases, dict) and isinstance(aliases.get(python_variable), str):
        return cast("str", aliases[python_variable])
    return python_variable


def document_references(module: ModuleType) -> DocumentReferences:
    """Index the public declarations and nested blocks available during document export."""
    diagrams: dict[int, list[str]] = {}
    diagram_names: set[str] = set()
    blocks = [block for _, block in iter_manifest_objects(module)]
    for variable, diagram in iter_diagram_objects(module):
        name = scryr_variable_name(module, variable)
        diagrams.setdefault(id(diagram), []).append(name)
        diagram_names.add(name)
        blocks.extend(diagram.manifests)
    # Inline diagram blocks and legacy embedded block connections are also serialized.
    exported_blocks: dict[int, Manifest] = {}
    while blocks:
        block = blocks.pop()
        if id(block) in exported_blocks:
            continue
        exported_blocks[id(block)] = block
        blocks.extend(edge for edge in block.connections if isinstance(edge, Manifest))

    targets = [
        connection.target
        for block in exported_blocks.values()
        for connection in block.connections
        if isinstance(connection, Connection) and isinstance(connection.target, Manifest)
    ]
    indexed_blocks = [*exported_blocks.values(), *targets]
    manifest_identifiers: dict[str, set[str]] = {}
    for block in indexed_blocks:
        if block.identifier is not None:
            manifest_identifiers.setdefault(block.identifier, set()).add(block.title)
    forges = {id(forge): forge.identifier for _, forge in iter_forge_objects(module)}
    forge_identifiers = set(forges.values())
    resolved = {identity: names[0] for identity, names in diagrams.items() if len(names) == 1}
    environment = getattr(module, SCRYR_ENVIRONMENT_NAME, None)
    references = DocumentReferences(
        diagram_identifiers=resolved,
        environment=environment if isinstance(environment, Environment) else None,
        manifest_identifiers=manifest_identifiers,
        manifest_titles={block.title for block in indexed_blocks},
    )
    for block in exported_blocks.values():
        for forge in block.forges:
            if (isinstance(forge, Forge) and id(forge) not in forges) or (
                isinstance(forge, ForgeRef) and forge.identifier not in forge_identifiers
            ):
                msg = f"Block {block.title!r} references unknown forge {forge.identifier!r}"
                raise ValueError(msg)
        _validate_block_connections(block, references, diagrams, diagram_names)
    return references


def _validate_block_connections(
    block: Manifest,
    references: DocumentReferences,
    diagrams: dict[int, list[str]],
    diagram_names: set[str],
) -> None:
    """Validate resolved edges and the verification edge within a document."""
    outgoing_titles = set()
    for connection in block.connections:
        if isinstance(connection, Manifest):
            outgoing_titles.add(connection.title)
            continue
        target = connection.target
        if isinstance(target, Diagram):
            if id(target) not in references.diagram_identifiers:
                names = diagrams.get(id(target), [])
                msg = (
                    f"Block {block.title!r} needs one public binding for diagram "
                    f"{target.title!r}. Found {names}. "
                    "Use DiagramRef to select a specific binding."
                )
                raise ValueError(msg)
        elif isinstance(target, DiagramRef) and target.identifier not in diagram_names:
            msg = f"Block {block.title!r} references unknown diagram {target.identifier!r}"
            raise ValueError(msg)
        elif isinstance(target, ManifestRef):
            try:
                outgoing_titles.add(references.manifest_title(target))
            except ValueError as exc:
                msg = f"Block {block.title!r} references {exc}"
                raise ValueError(msg) from exc
        elif isinstance(target, Manifest):
            outgoing_titles.add(target.title)
    if (
        block.verification is not None
        and (dependency := block.verification.connection) is not None
        and references.manifest_title(dependency) not in outgoing_titles
    ):
        msg = f"Verification on {block.title!r} must refer to an outgoing manifest connection"
        raise ValueError(msg)


def emit_manifest_values(
    module: ModuleType, *, references: DocumentReferences | None = None
) -> list[ManifestValueRecord]:
    """Serialize public manifest instances from a loaded module."""
    if references is None:
        references = document_references(module)
    return [
        {
            "kind": "manifest",
            "variable_name": scryr_variable_name(module, variable),
            "manifest": cast(
                "ManifestJsonObject", json.loads(obj.model_dump_json(context=references))
            ),
        }
        for variable, obj in iter_manifest_objects(module)
    ]


def emit_forge_values(module: ModuleType) -> list[ForgeValueRecord]:
    """Serialize public forge instances from a loaded module."""
    return [
        {
            "kind": "forge",
            "variable_name": scryr_variable_name(module, variable),
            "forge": cast("ForgeJsonObject", json.loads(obj.model_dump_json())),
        }
        for variable, obj in iter_forge_objects(module)
    ]


def emit_diagram_values(
    module: ModuleType, *, references: DocumentReferences | None = None
) -> list[DiagramValueRecord]:
    """Serialize public diagram instances from a loaded module."""
    if references is None:
        references = document_references(module)
    manifest_pool = [obj for _, obj in iter_manifest_objects(module)]
    metadata = {"environment": references.environment.value} if references.environment else {}
    return [
        {
            "kind": "diagram",
            "variable_name": scryr_variable_name(module, variable),
            "diagram": {
                **obj.to_dict(manifest_pool=manifest_pool, context=references),
                **metadata,
            },
        }
        for variable, obj in iter_diagram_objects(module)
    ]


def emit_flow_values(module: ModuleType) -> list[ScryrValueRecord]:
    """Include standalone flows and inline collector presets in the local execution plan."""
    flows: dict[str, Flow] = {}
    bindings: dict[str, list[str]] = {}

    def register(flow: Flow) -> None:
        if flows.setdefault(flow.identifier, flow) is not flow:
            msg = f"Duplicate Flow identifier {flow.identifier!r}"
            raise ValueError(msg)

    for variable, value in inspect.getmembers(module):
        if isinstance(value, Flow) and not variable.startswith("_"):
            register(value)
    for _, block in iter_manifest_objects(module):
        for collector in block.flow_collectors:
            register(collector.flow)
            bindings.setdefault(collector.flow.identifier, []).append(
                collector.integration.identifier
            )
    return [
        {
            "kind": "flow",
            "variable_name": name,
            "flow": {**flow.model_dump(mode="json"), "collectors": bindings.get(name, [])},
        }
        for name, flow in flows.items()
    ]


def emit_scryr_values(module: ModuleType) -> list[ScryrValueRecord]:
    """Serialize all public top-level Scryr constructs from a loaded module."""
    references = document_references(module)
    return [
        *emit_manifest_values(module, references=references),
        *emit_forge_values(module),
        *emit_flow_values(module),
        *emit_diagram_values(module, references=references),
    ]


def emit_manifest_types(module: ModuleType) -> list[ManifestTypeRecord]:
    """Describe declared and runtime field types for public top-level constructs."""
    block_types: list[ManifestTypeRecord] = []
    for kind, variable, obj in (
        ("manifest", variable, obj) for variable, obj in iter_manifest_objects(module)
    ):
        fields = obj.__class__.model_fields
        field_types = {
            field_name: {
                "declared": _annotation_type_name(fields[field_name].annotation),
                "runtime": _value_type_name(
                    getattr(obj, field_name),
                    fields[field_name].annotation,
                ),
            }
            for field_name in fields
        }
        block_types.append(
            {
                "kind": kind,
                "variable": scryr_variable_name(module, variable),
                "manifest_name": obj.title,
                "field_types": field_types,
            }
        )
    forge_objects = (("forge", variable, obj) for variable, obj in iter_forge_objects(module))
    for kind, variable, obj in forge_objects:
        fields = obj.__class__.model_fields
        field_types = {
            field_name: {
                "declared": _annotation_type_name(fields[field_name].annotation),
                "runtime": _value_type_name(
                    getattr(obj, field_name),
                    fields[field_name].annotation,
                ),
            }
            for field_name in fields
        }
        block_types.append(
            {
                "kind": kind,
                "variable": scryr_variable_name(module, variable),
                "forge_name": obj.identifier,
                "field_types": field_types,
            }
        )
    diagram_objects = (("diagram", variable, obj) for variable, obj in iter_diagram_objects(module))
    for kind, variable, obj in diagram_objects:
        fields = obj.__class__.model_fields
        field_types = {
            field_name: {
                "declared": _annotation_type_name(fields[field_name].annotation),
                "runtime": _value_type_name(
                    getattr(obj, field_name),
                    fields[field_name].annotation,
                ),
            }
            for field_name in fields
        }
        block_types.append(
            {
                "kind": kind,
                "variable": scryr_variable_name(module, variable),
                "diagram_name": obj.title,
                "field_types": field_types,
            }
        )
    return block_types


def emit_manifest_schema() -> ManifestSchema:
    """Return the serialized top-level Scryr model JSON schemas."""
    Forge.model_rebuild()
    Manifest.model_rebuild()
    Diagram.model_rebuild()
    return {
        "title": "ScryrManifestSchema",
        "models": {
            "Manifest": cast(
                "ManifestJsonObject",
                Manifest.model_json_schema(mode="serialization"),
            ),
            "Forge": cast("ForgeJsonObject", Forge.model_json_schema(mode="serialization")),
            "Diagram": cast(
                "DiagramJsonObject",
                Diagram.model_json_schema(mode="serialization"),
            ),
        },
    }


def run_manifest_file(
    manifest_file: str | Path,
    mode: str = "--json",
    *,
    environment: Environment | None = None,
) -> ManifestPayload:
    """Execute one manifest file and return the requested serialized payload."""
    if mode == "--schema":
        return emit_manifest_schema()

    module = load_manifest_module(manifest_file, environment=environment)
    if mode == "--types":
        return emit_manifest_types(module)
    return emit_scryr_values(module)
