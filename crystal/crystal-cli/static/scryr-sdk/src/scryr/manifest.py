"""Manifest data models."""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from enum import Enum, StrEnum
from typing import (
    TYPE_CHECKING,
    Annotated,
    Any,
    ClassVar,
    Literal,
    Never,
    Unpack,
    override,
)
from urllib.parse import urlsplit

from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    FieldSerializationInfo,
    PlainSerializer,
    PrivateAttr,
    StringConstraints,
    TypeAdapter,
    field_serializer,
    field_validator,
    model_validator,
)
from typing_extensions import TypedDict

from .collectors import (
    CollectorDeclaration,
    CycloneDXCollector,
    EnvironmentVariableName,
    GitHubDeliveryCollector,
    GitHubVulnerabilitiesCollector,
    HealthCollector,
    JUnitCollector,
    K6Collector,
    MetricsCollector,
    ReportPath,
    SARIFCollector,
    SecretPresenceCollector,
    SettingsCollector,
    SPDXCollector,
    TrivyCollector,
)
from .delivery import GitHubDelivery
from .metrics_source import PostHogSource  # noqa: TC001
from .performance import K6Performance
from .references import DiagramRef, DocumentReferences, ForgeRef, ManifestRef
from .security import TrivySecurity
from .types import (
    CalendarVersion,
    Classification,
    DeploymentTarget,
    IncrementalVersion,
    Label,
    Markdown,
    MetricTool,
    ProgrammingLanguage,
    SemVer,
    Url,
    Version,
    WebFramework,
)
from .verification import JUnitVerification

if TYPE_CHECKING:
    import builtins
    from collections.abc import Callable

    from pydantic import ModelWrapValidatorHandler
    from pydantic.main import IncEx

type ForgePrimitive = str | int | float | bool
type ForgeEnvValue = ForgePrimitive | ForgeEnvDirective
type ForgeToolSpec = str | Sequence[str] | ForgeTool
type ForgeTaskRunStep = str | ForgeTaskCommand | ForgeTaskBatch
type ForgeTaskRun = str | Sequence[ForgeTaskRunStep]
type ForgeTaskDependency = str | ForgeTaskCommand
type ForgeTaskDependencyList = ForgeTaskDependency | Sequence[ForgeTaskDependency]
type ForgeTaskSpec = str | Sequence[ForgeTaskRunStep] | ForgeTask


_QUERY_MISSING = object()


def _parse_version_value(value: object) -> Version:
    """Coerce incoming wire values into strongly typed version models."""
    if isinstance(value, str):
        for constructor in (SemVer, CalendarVersion, IncrementalVersion):
            try:
                return constructor(value)
            except ValueError:
                continue

        msg = (
            "Unsupported version format. Supported: SemVer (MAJOR.MINOR.PATCH), "
            "Calendar (YEAR.MONTH), Incremental (Numbering). "
            f"Input: {value!r}."
        )
        raise ValueError(msg)
    if isinstance(value, (SemVer, CalendarVersion, IncrementalVersion)):
        return value

    msg = "version must be a version string or a supported version model"
    raise TypeError(msg)


class _Section(BaseModel):
    """Base model for optional Manifest section data."""

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )


class CardType(StrEnum):
    """Select the kind of content shown on a map block."""

    INFO = "info"
    HEALTH = "health"
    VULNERABILITIES = "vulnerabilities"
    SECRETS = "secrets"
    SETTING = "secrets"
    ARTIFACTS = "artifacts"
    DEPLOYMENTS = "deployments"
    RUNTIME = "runtime"
    METRICS = "metrics"


LocalServiceId = Annotated[
    str, Field(min_length=1, max_length=128, pattern=r"^[a-z0-9][a-z0-9._-]*$")
]
ManifestIdentifier = Annotated[
    str, Field(min_length=1, max_length=256, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$")
]


def _serialize_manifest_identifier(value: str, info: FieldSerializationInfo) -> ManifestIdentifier:
    if isinstance(info.context, DocumentReferences):
        return info.context.manifest_identifier(value)
    return value


class LocalService(_Section):
    """Declare a foreground command and its local health endpoint."""

    model_config = ConfigDict(hide_input_in_errors=True)

    id: LocalServiceId = Field(description="Stable ID used by the Runtime card actions")
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)] = Field(
        validation_alias=AliasChoices("title", "name"),
        serialization_alias="name",
        description="Display title of the service",
    )
    start: list[str] = Field(min_length=1, description="Executable and its arguments")
    health: Url | str = Field(description="Loopback HTTP or TCP endpoint used to check readiness")
    service_port: int | None = Field(
        default=None,
        strict=True,
        ge=1,
        le=65535,
        serialization_alias="servicePort",
        validation_alias=AliasChoices("service_port", "servicePort"),
        exclude_if=lambda value: value is None,
        description="Port inside the service when it differs from the health URL port",
    )

    @field_serializer("id")
    def _serialize_service_id(self, value: str, info: FieldSerializationInfo) -> LocalServiceId:
        if isinstance(info.context, DocumentReferences):
            return info.context.local_service_identifier(value)
        return value

    @field_validator("start")
    @classmethod
    def _validate_start(cls, start: list[str]) -> list[str]:
        if not start[0].strip() or any("\0" in arg for arg in start):
            msg = "Start needs an executable and arguments without NUL characters"
            raise ValueError(msg)
        return start

    @field_validator("health")
    @classmethod
    def _validate_health(cls, health: Url | str) -> Url:
        message = "Health must be a loopback HTTP URL or a TCP endpoint with an explicit port"
        try:
            endpoint = urlsplit(health)
            port = endpoint.port
        except ValueError as error:
            raise ValueError(message) from error
        if (
            endpoint.scheme not in {"http", "tcp"}
            or endpoint.hostname not in {"127.0.0.1", "::1"}
            or endpoint.username is not None
            or endpoint.password is not None
            or port == 0
            or (
                endpoint.scheme == "tcp"
                and (
                    port is None
                    or endpoint.path not in {"", "/"}
                    or endpoint.query
                    or endpoint.fragment
                )
            )
        ):
            raise ValueError(message)
        return Url(health)


class SecretRequirement(_Section):
    """Declare the name and environment of a required secret."""

    model_config = ConfigDict(hide_input_in_errors=True)

    identifier: EnvironmentVariableName = Field(
        validation_alias=AliasChoices("identifier", "name"), serialization_alias="name"
    )
    environment: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class Link(BaseModel):
    """A site link with a display title and URL."""

    model_config = ConfigDict(extra="forbid", validate_default=True, serialize_by_alias=True)

    title: Label | str = Field(
        default=Label(""),
        validation_alias=AliasChoices("title", "site_name"),
        serialization_alias="site_name",
        description="Display title for the site",
    )
    http_url: Url | str = Field(default=Url(""), description="URL of the site")


def _deployment_from_id(value: object) -> object:
    """Resolve a serialized deployment identifier before Pydantic enum validation."""
    if isinstance(value, str):
        return next((target for target in DeploymentTarget if target.id == value), value)
    return value


def _framework_from_id(value: object) -> object:
    """Resolve a serialized framework identifier before Pydantic enum validation."""
    if isinstance(value, str):
        return next(
            (framework for framework in WebFramework if framework.framework == value), value
        )
    return value


class Info(_Section):
    """Manifest section for Info data."""

    description: Markdown = Field(
        default=Markdown(""), description="Service description in GitHub-flavored Markdown"
    )
    version: Version = Field(
        default_factory=lambda: SemVer.parse("0.1.0"),
        description=(
            "Service version supporting SemVer (MAJOR.MINOR.PATCH), "
            "Calendar (YEAR.MONTH), or Incremental (Numbering)"
        ),
    )
    languages: list[ProgrammingLanguage] = Field(
        default_factory=list, description="Programming languages in use"
    )
    frameworks: list[WebFramework] = Field(
        default_factory=list, description="Web frameworks in use"
    )
    deployments: list[DeploymentTarget] = Field(
        default_factory=list, description="Deployment targets and infrastructure as code tools"
    )
    owners: str = Field(default="", description="Owners responsible for this service")
    metric_tools: list[MetricTool] = Field(
        default_factory=list,
        serialization_alias="metricTools",
        validation_alias=AliasChoices("metric_tools", "metricTools"),
        description="Monitoring, tracing, and log aggregation tools",
    )
    docs: list[Link] = Field(default_factory=list, description="Documentation links")
    website: list[Link] = Field(default_factory=list, description="Website links")

    @field_validator("description", mode="before")
    @classmethod
    def _parse_description(cls, value: object) -> Markdown:
        if not isinstance(value, str):
            msg = "description must be Markdown text"
            raise ValueError(msg)  # noqa: TRY004 - Pydantic wraps ValueError as validation errors.
        return Markdown(value)

    @field_validator("version", mode="before")
    @classmethod
    def _parse_version_input(cls, value: object) -> Version:
        return _parse_version_value(value)

    @field_serializer("version")
    def _serialize_version(self, value: Version) -> str:
        return str(value)

    @field_validator("deployments", mode="before")
    @classmethod
    def _parse_deployments(cls, value: object) -> object:
        if isinstance(value, list):
            return [_deployment_from_id(item) for item in value]
        return value

    @field_validator("frameworks", mode="before")
    @classmethod
    def _parse_frameworks(cls, value: object) -> object:
        if isinstance(value, list):
            return [_framework_from_id(item) for item in value]
        return value

    @field_serializer("frameworks")
    def _serialize_frameworks(self, value: list[WebFramework]) -> list[str]:
        return [framework.framework for framework in value]

    @field_validator("metric_tools")
    @classmethod
    def _deduplicate_metric_tools(cls, value: list[MetricTool]) -> list[MetricTool]:
        return list(dict.fromkeys(value))

    @field_serializer("deployments")
    def _serialize_deployments(self, value: list[DeploymentTarget]) -> list[str]:
        return [target.id for target in value]

    @field_serializer("languages", "metric_tools")
    def _serialize_value_enums(
        self, value: list[ProgrammingLanguage] | list[MetricTool]
    ) -> list[str]:
        return [item.value for item in value]


class OtherDiagram(_Section):
    """Manifest section for OtherDiagram data."""

    diagrams: list[Label | str] | None = Field(
        default=None,
        description="Names of the diagrams this block belongs to",
    )


class ForgeEnvDirective(BaseModel):
    """A typed mise `[env]` or `[vars]` directive value."""

    model_config = ConfigDict(extra="allow", validate_default=True)

    value: ForgePrimitive | list[str] | None = Field(
        default=None,
        description="Explicit value for the variable or var directive",
    )
    default: str | int | bool | None = Field(
        default=None,
        description="Fallback value used only when no earlier value is set",
    )
    required: str | bool | None = Field(
        default=None,
        description="Required-variable marker or error message",
    )
    path: str | list[str] | None = Field(
        default=None,
        description="Path value or path list for mise path-like directives",
    )
    tools: bool = Field(
        default=False,
        description="Resolve this directive after tool-provided environment values are available",
    )
    redact: bool = Field(default=False, description="Redact this value from mise task output")


class ForgeTool(BaseModel):
    """Detailed mise `[tools]` entry."""

    model_config = ConfigDict(extra="allow", validate_default=True)

    version: str | list[str] = Field(description="Tool version or versions")
    os: str | list[str] | None = Field(default=None, description="Operating systems for this tool")
    depends: list[str] = Field(
        default_factory=list,
        description="Tools that should be installed before this tool",
    )
    install_env: dict[str, ForgePrimitive] = Field(
        default_factory=dict,
        description="Environment variables used while installing this tool",
    )
    postinstall: str | list[str] | None = Field(
        default=None,
        description="Command or commands to run after installing this tool",
    )


class ForgeTaskCommand(BaseModel):
    """Structured mise task reference used in `run`, `depends`, and related fields."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    task: str = Field(description="Task name to run")
    args: list[str] = Field(default_factory=list, description="Arguments passed to the task")
    env: dict[str, ForgePrimitive] = Field(
        default_factory=dict,
        description="Environment variables passed to the task reference",
    )


class ForgeTaskBatch(BaseModel):
    """Parallel task batch used inside a mise task `run` list."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    tasks: list[str] = Field(default_factory=list, description="Task names to run in parallel")


class ForgeTaskConfirm(BaseModel):
    """Detailed mise task confirmation prompt."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    message: str = Field(description="Prompt shown before running the task")
    default: str | bool | None = Field(default=None, description="Default confirmation response")


class ForgeTask(BaseModel):
    """Detailed mise `[tasks.<name>]` entry."""

    model_config = ConfigDict(extra="allow", validate_default=True)

    run: ForgeTaskRun | None = Field(default=None, description="Command or commands to run")
    run_windows: ForgeTaskRun | None = Field(
        default=None,
        description="Windows-specific command or commands to run",
    )
    description: Markdown | str = Field(default=Markdown(""), description="Task description")
    alias: str | list[str] | None = Field(default=None, description="Task alias or aliases")
    depends: ForgeTaskDependencyList | None = Field(
        default=None,
        description="Tasks that must run before this task",
    )
    depends_post: ForgeTaskDependencyList | None = Field(
        default=None,
        description="Tasks that run after this task completes",
    )
    wait_for: ForgeTaskDependencyList | None = Field(
        default=None,
        description="Optional tasks to wait for if already running",
    )
    env: dict[str, ForgeEnvValue] = Field(
        default_factory=dict,
        description="Task-local environment variables",
    )
    tools: dict[str, ForgeToolSpec] = Field(
        default_factory=dict,
        description="Task-local tool versions",
    )
    dir: str | None = Field(default=None, description="Task working directory")
    hide: bool = Field(default=False, description="Hide this task from task listings")
    confirm: str | ForgeTaskConfirm | None = Field(
        default=None,
        description="Confirmation prompt shown before running the task",
    )
    file: str | None = Field(default=None, description="External script file to execute")
    raw: bool = Field(default=False, description="Connect task directly to stdio")
    raw_args: bool = Field(default=False, description="Pass task arguments through verbatim")
    interactive: bool = Field(default=False, description="Run with exclusive interactive stdio")
    sources: str | list[str] | None = Field(default=None, description="Task input files or globs")
    outputs: str | list[str] | None = Field(default=None, description="Task output files or globs")
    shell: str | None = Field(default=None, description="Shell used to run inline task commands")
    quiet: bool = Field(default=False, description="Suppress mise task runner output")
    silent: bool | Literal["stdout", "stderr"] = Field(
        default=False,
        description="Suppress task output",
    )
    output: str | None = Field(default=None, description="Task output style")
    usage: str | None = Field(default=None, description="Task argument usage specification")


class ForgePythonSettings(BaseModel):
    """Configure how mise provisions Python and activates virtual environments."""

    model_config = ConfigDict(extra="allow", strict=True)

    uv_venv_auto: str | None = Field(default=None, exclude_if=lambda value: value is None)
    venv_stdlib: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    default_packages_file: str | None = Field(default=None, exclude_if=lambda value: value is None)
    pyenv_repo: str | None = Field(default=None, exclude_if=lambda value: value is None)


class ForgeSettings(BaseModel):
    """Typed mise settings with support for additional backend-specific options."""

    model_config = ConfigDict(extra="allow", strict=True)

    jobs: int | None = Field(default=None, ge=1, exclude_if=lambda value: value is None)
    auto_install: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    experimental: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    locked: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    offline: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    prefer_offline: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    disable_tools: list[str] | None = Field(default=None, exclude_if=lambda value: value is None)
    disable_backends: list[str] | None = Field(default=None, exclude_if=lambda value: value is None)
    pin: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    quiet: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    verbose: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    python: ForgePythonSettings | None = Field(default=None, exclude_if=lambda value: value is None)


class ForgeTaskConfig(BaseModel):
    """Configure the task search paths and default working directory."""

    model_config = ConfigDict(extra="forbid", strict=True)

    dir: str | None = Field(default=None, exclude_if=lambda value: value is None)
    includes: list[str] | None = Field(default=None, exclude_if=lambda value: value is None)


class Forge(BaseModel):
    """A top-level Scryr construct wrapping a fully typed mise.toml file."""

    model_config = ConfigDict(extra="forbid", validate_default=True, serialize_by_alias=True)

    identifier: Label | str = Field(
        default=Label(""),
        validation_alias=AliasChoices("identifier", "name"),
        serialization_alias="name",
        description="Identifier used to select and reference this forge",
    )
    description: Markdown | str = Field(default=Markdown(""), description="Short description")
    file_name: str = Field(default="mise.toml", description="Target mise config filename")
    image: str | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        pattern=(
            r"^[a-zA-Z0-9][a-zA-Z0-9._:-]*(/[a-zA-Z0-9][a-zA-Z0-9._:-]*)*"
            r"(@[a-zA-Z0-9_+-]+:[a-zA-Z0-9._=-]+)?$"
        ),
        description="Optional OCI image containing mise for the BoxLite guest",
    )
    tools: dict[str, ForgeToolSpec] = Field(
        default_factory=dict,
        description="mise `[tools]` table",
    )
    env: dict[str, ForgeEnvValue] = Field(
        default_factory=dict,
        description="mise `[env]` table",
    )
    vars: dict[str, ForgeEnvValue] = Field(
        default_factory=dict,
        description="mise `[vars]` table",
    )
    tasks: dict[str, ForgeTaskSpec] = Field(
        default_factory=dict,
        description="mise `[tasks]` table",
    )
    min_version: str | None = Field(
        default=None, exclude_if=lambda value: value is None, description="Minimum mise version"
    )
    task_config: ForgeTaskConfig | None = Field(
        default=None, exclude_if=lambda value: value is None, description="mise task defaults"
    )
    settings: ForgeSettings | dict[str, object] = Field(
        default_factory=dict,
        description="mise `[settings]` table",
    )
    plugins: dict[str, str] = Field(
        default_factory=dict,
        description="mise `[plugins]` table",
    )
    redactions: list[str] = Field(
        default_factory=list,
        description="Environment variable patterns that should be redacted",
    )
    raw: dict[str, object] = Field(
        default_factory=dict,
        description="Additional mise TOML sections not yet modeled by Scryr",
    )

    @field_validator("settings")
    @classmethod
    def _validate_settings(
        cls, value: ForgeSettings | dict[str, object]
    ) -> ForgeSettings | dict[str, object]:
        """Validate legacy dictionaries while retaining mapping access for their callers."""
        if isinstance(value, dict):
            ForgeSettings.model_validate(value)
        return value

    def to_mise_dict(self) -> builtins.dict[str, Any]:
        """Return only the mise.toml content represented by this forge."""
        data = self.model_dump(
            mode="json", exclude={"identifier", "description", "file_name", "image", "raw"}
        )
        return {**data, **self.raw}

    def to_dict(self) -> builtins.dict[str, Any]:
        """Return a plain dict (JSON-safe) representation of this forge."""
        import json

        return json.loads(self.model_dump_json())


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
        if path.split("/", maxsplit=1)[0].casefold() in {"mise.toml", ".scryr"}:
            msg = "The generated mise.toml and Scryr state are reserved"
            raise ValueError(msg)
        return path


class Flow(BaseModel):
    """Run one named Forge task with explicit file inputs and saved outputs."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    identifier: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
    forge: Forge
    task: str = Field(pattern=r"^[A-Za-z0-9_][A-Za-z0-9._:/-]*$")
    inputs: list[FlowFile] = Field(default_factory=list)
    outputs: list[FlowFile] = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_task(self) -> Flow:
        if (
            not self.forge.identifier
            or self.task not in self.forge.tasks
            or "tasks" in self.forge.raw
        ):
            msg = "Flow requires a named Forge and a declared Forge task"
            raise ValueError(msg)
        paths = {item.path.casefold() for item in self.inputs + self.outputs}
        if len(paths) != len(self.inputs) + len(self.outputs):
            msg = "Flow input and output paths must be distinct"
            raise ValueError(msg)
        for path in paths:
            parts = path.split("/")
            if any("/".join(parts[:end]) in paths for end in range(1, len(parts))):
                msg = "Flow paths cannot be both files and directories"
                raise ValueError(msg)
        return self


class Collector(BaseModel):
    """A reusable Forge and Flow paired with a report integration."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    flow: Flow
    integration: (
        JUnitCollector
        | TrivyCollector
        | SARIFCollector
        | HealthCollector
        | SettingsCollector
        | CycloneDXCollector
        | SPDXCollector
    )

    @model_validator(mode="after")
    def _match_output(self) -> Collector:
        for output in self.flow.outputs:
            if (
                output.path == self.integration.report_path
                and output.format.value == self.integration.provider.value
            ):
                return self
        msg = "Collector report_path and provider must match a typed Flow output"
        raise ValueError(msg)

    @classmethod
    def node_tests(
        cls, *, identifier: str, suite: str, node: str = "26.15.0", image: str | None = None
    ) -> Collector:
        """Run a Node test file and publish its JUnit report, including test failures."""
        test = FlowFile(path=suite)
        forge = Forge(
            identifier=f"{identifier}-node",
            image=image,
            tools={"node": node},
            env={"SCRYR_SUITE": test.path},
            tasks={
                "test": ForgeTask(
                    run='node --test --test-reporter=junit "./$SCRYR_SUITE" > tests.xml'
                    " || test -s tests.xml"
                )
            },
        )
        return cls(
            flow=Flow(
                identifier=identifier,
                forge=forge,
                task="test",
                inputs=[test],
                outputs=[FlowFile(path="tests.xml", format=ReportFormat.junit)],
            ),
            integration=JUnitCollector(identifier=identifier, report_path="tests.xml"),
        )


class ConnectionType(StrEnum):
    """How the declaring component interacts with the target."""

    calls = "calls"
    depends_on = "depends_on"
    pulls_from = "pulls_from"
    pushes_to = "pushes_to"
    publishes_to = "publishes_to"
    subscribes_to = "subscribes_to"
    replicates_to = "replicates_to"
    syncs_with = "syncs_with"
    contains_diagram = "contains_diagram"


class Connection(BaseModel):
    """A typed connection from the declaring block to another block or a child diagram."""

    model_config = ConfigDict(extra="forbid", validate_default=True)

    target: Manifest | Diagram | ManifestRef | DiagramRef = Field(
        description="Target declaration or a typed forward reference"
    )
    kind: ConnectionType | None = Field(
        default=None, description="How this component relates to the target"
    )
    description: Markdown | str | None = Field(
        default=None, description="Markdown explaining what the connection does"
    )

    def __init__(
        self,
        *,
        target: Manifest | Diagram | ManifestRef | DiagramRef,
        kind: ConnectionType | None = None,
        description: Markdown | str | None = None,
        **extra: Never,
    ) -> None:
        """Connect to a declaration or a typed forward reference."""
        if isinstance(target, str):
            msg = "Use a Manifest, Diagram, ManifestRef or DiagramRef as the connection target"
            raise TypeError(msg)
        super().__init__(target=target, kind=kind, description=description, **extra)

    @model_validator(mode="wrap")
    @classmethod
    def _read_wire_target(
        cls, value: object, handler: ModelWrapValidatorHandler[Connection]
    ) -> Connection:
        if isinstance(value, dict) and "target" not in value:
            msg = "A connection requires a target"
            raise ValueError(msg)
        if isinstance(value, dict) and isinstance(target := value.get("target"), str):
            reference = (
                DiagramRef(identifier=target)
                if value.get("kind") == ConnectionType.contains_diagram
                else ManifestRef.from_wire_title(target)
            )
            value = {**value, "target": reference}
        return handler(value)

    @field_validator("target")
    @classmethod
    def _validate_target(
        cls, target: Manifest | Diagram | ManifestRef | DiagramRef
    ) -> Manifest | Diagram | ManifestRef | DiagramRef:
        if isinstance(target, Manifest) and not target.title.strip():
            msg = "Connection target must have a block title"
            raise ValueError(msg)
        return target

    @model_validator(mode="after")
    def _validate_diagram_target(self) -> Connection:
        diagram_target = isinstance(self.target, (Diagram, DiagramRef))
        if self.kind is ConnectionType.contains_diagram and not diagram_target:
            msg = "A contains_diagram target must be a Diagram or DiagramRef"
            raise ValueError(msg)
        if diagram_target and self.kind is not ConnectionType.contains_diagram:
            msg = "A Diagram target requires ConnectionType.contains_diagram"
            raise ValueError(msg)
        return self

    @field_serializer("target")
    def _serialize_target(
        self,
        target: Manifest | Diagram | ManifestRef | DiagramRef,
        info: FieldSerializationInfo,
    ) -> str:
        if isinstance(target, Diagram):
            if isinstance(info.context, DocumentReferences):
                return info.context.diagram_identifier(info.context.diagram_identifiers[id(target)])
            msg = "Export the containing document to resolve a Diagram object to its variable name"
            raise ValueError(msg)
        if isinstance(target, DiagramRef):
            if isinstance(info.context, DocumentReferences):
                return info.context.diagram_identifier(target.identifier)
            return target.identifier
        if isinstance(target, ManifestRef):
            if isinstance(info.context, DocumentReferences):
                return info.context.manifest_title(target)
            return target.identifier
        return str(target.title)


class Manifest(BaseModel):
    """A data model representing a single Scryr block."""

    _flow_collectors: list[Collector] = PrivateAttr(default_factory=list)
    Info: ClassVar[type[Info]] = Info
    OtherDiagram: ClassVar[type[OtherDiagram]] = OtherDiagram

    model_config = ConfigDict(
        extra="forbid",
        hide_input_in_errors=True,
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )

    identifier: (
        Annotated[ManifestIdentifier, PlainSerializer(_serialize_manifest_identifier)] | None
    ) = Field(
        default=None,
        serialization_alias="manifestId",
        validation_alias=AliasChoices("identifier", "manifestId", "manifest_id"),
        description="Stable, organization-scoped identity for operational history",
    )

    # Core identity and graph topology.
    title: Label | str = Field(
        default=Label(""),
        validation_alias=AliasChoices("title", "name"),
        serialization_alias="name",
        description="Display title for the component",
    )
    icon: Label | str = Field(default=Label(""), description="Emoji or small icon string")
    classification: Classification = Field(
        default=Classification.public_api,
        description="Block classification for architecture visualization",
    )
    tags: list[Label | str] = Field(
        default_factory=list, description="Arbitrary tags for categorization and filtering"
    )
    connections: list[Manifest | Connection] = Field(
        default_factory=list,
        description="Named connections to other blocks or child diagrams",
    )
    forges: list[Forge | ForgeRef] = Field(
        default_factory=list,
        description="Named forge configurations this component uses",
    )

    # Manifest sections. Names intentionally match the map surface, but remain
    # domain-level Manifest section models rather than UI component references.
    card_types: list[CardType] | None = Field(
        default=None,
        serialization_alias="cardTypes",
        validation_alias=AliasChoices("card_types", "cardTypes"),
        exclude_if=lambda value: value is None,
        description="Select visible cards. Omit to infer the cards from existing configuration.",
    )
    local_services: list[LocalService] = Field(
        default_factory=list,
        max_length=32,
        serialization_alias="localServices",
        validation_alias=AliasChoices("local_services", "localServices"),
        exclude_if=lambda value: not value,
        description="Local commands, ports, and health endpoints for the Runtime card",
    )
    info: Info = Field(default_factory=Info)
    analytics: PostHogSource | None = Field(default=None)
    delivery: GitHubDelivery | None = Field(default=None)
    verification: JUnitVerification | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    performance: K6Performance | None = Field(default=None, exclude_if=lambda value: value is None)
    security: TrivySecurity | None = Field(default=None, exclude_if=lambda value: value is None)
    secrets: list[SecretRequirement] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    collectors: list[CollectorDeclaration] = Field(
        default_factory=list, exclude_if=lambda value: not value
    )
    other_diagram: OtherDiagram | None = Field(
        default=None,
        serialization_alias="otherDiagram",
        validation_alias=AliasChoices("other_diagram", "otherDiagram"),
    )

    def __init__(  # noqa: PLR0913
        self,
        *,
        identifier: str | None = None,
        title: Label | str = "",
        icon: Label | str = "",
        classification: Classification = Classification.public_api,
        tags: list[Label | str] | None = None,
        connections: list[Manifest | Connection] | None = None,
        forges: Sequence[Forge | ForgeRef] | None = None,
        card_types: list[CardType] | None = None,
        local_services: list[LocalService] | None = None,
        info: Info | None = None,
        analytics: PostHogSource | None = None,
        delivery: GitHubDelivery | None = None,
        verification: JUnitVerification | None = None,
        performance: K6Performance | None = None,
        security: TrivySecurity | None = None,
        secrets: list[SecretRequirement] | None = None,
        collectors: Sequence[CollectorDeclaration | Collector] | None = None,
        other_diagram: OtherDiagram | None = None,
        description: Markdown | str | None = None,
        version: Version | str | None = None,
        languages: list[ProgrammingLanguage] | None = None,
        frameworks: list[WebFramework] | None = None,
        deployments: list[DeploymentTarget] | None = None,
        owners: str | None = None,
        metric_tools: list[MetricTool] | None = None,
        docs: list[Link] | None = None,
        website: list[Link] | None = None,
        **extra: Never,
    ) -> None:
        """Create a manifest, accepting common section fields as init-only sugar."""
        if forges is not None and any(isinstance(forge, str) for forge in forges):
            msg = "Use Forge declarations or ForgeRef objects in forges"
            raise TypeError(msg)
        data: dict[str, Any] = {
            "icon": icon,
            "classification": classification,
        }
        data.update(extra)
        if title or "name" not in data:
            data["title"] = title
        optional_fields = {
            "identifier": identifier,
            "tags": tags,
            "connections": connections,
            "forges": forges,
            "card_types": card_types,
            "local_services": local_services,
            "analytics": analytics,
            "delivery": delivery,
            "verification": verification,
            "performance": performance,
            "security": security,
            "secrets": secrets,
            "collectors": [
                item.integration if isinstance(item, Collector) else item for item in collectors
            ]
            if collectors is not None
            else None,
            "other_diagram": other_diagram,
        }
        data.update(
            {
                field_name: value
                for field_name, value in optional_fields.items()
                if value is not None
            }
        )

        info_updates = {
            "description": description,
            "version": version,
            "languages": languages,
            "frameworks": frameworks,
            "deployments": deployments,
            "owners": owners,
            "metric_tools": metric_tools,
            "docs": docs,
            "website": website,
        }
        info_updates = {
            field_name: value for field_name, value in info_updates.items() if value is not None
        }
        if info_updates:
            base_info = info.model_dump(mode="python", by_alias=False) if info else {}
            data["info"] = {**base_info, **info_updates}
        elif info is not None:
            data["info"] = info

        super().__init__(**data)
        self._flow_collectors = [item for item in collectors or () if isinstance(item, Collector)]

    @property
    def flow_collectors(self) -> Sequence[Collector]:
        """Return the local execution bindings for report collectors."""
        return self._flow_collectors

    @model_validator(mode="wrap")
    @classmethod
    def _read_wire_forges(
        cls, value: object, handler: ModelWrapValidatorHandler[Manifest]
    ) -> Manifest:
        if isinstance(value, dict) and isinstance(forges := value.get("forges"), list):
            value = {
                **value,
                "forges": [
                    ForgeRef(identifier=forge) if isinstance(forge, str) else forge
                    for forge in forges
                ],
            }
        return handler(value)

    @model_validator(mode="after")
    def _validate_card_declarations(self) -> Manifest:
        if self.card_types is not None and len(set(self.card_types)) != len(self.card_types):
            msg = "Card types must be unique within a manifest"
            raise ValueError(msg)
        if len({service.id for service in self.local_services}) != len(self.local_services):
            msg = "Local service IDs must be unique within a manifest"
            raise ValueError(msg)
        if self.card_types and CardType.RUNTIME in self.card_types and not self.local_services:
            msg = "The Runtime card requires local_services"
            raise ValueError(msg)
        has_metrics = any(isinstance(entry, MetricsCollector) for entry in self.collectors)
        if has_metrics and self.identifier is None:
            msg = "Metrics collectors require a stable manifest identifier"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _validate_health_and_secrets(self) -> Manifest:
        if self.identifier is None and (
            self.secrets
            or any(
                isinstance(entry, (HealthCollector, SettingsCollector)) for entry in self.collectors
            )
        ):
            msg = "Health, settings, and secret requirements need a stable manifest identifier"
            raise ValueError(msg)
        if len({(entry.identifier, entry.environment) for entry in self.secrets}) != len(
            self.secrets
        ):
            msg = "Secret names must be unique within an environment"
            raise ValueError(msg)
        max_secrets_per_environment = 256
        if any(
            count > max_secrets_per_environment
            for count in Counter(entry.environment for entry in self.secrets).values()
        ):
            msg = f"An environment can declare at most {max_secrets_per_environment} secret names"
            raise ValueError(msg)
        secret_collectors = sum(
            isinstance(entry, SecretPresenceCollector) for entry in self.collectors
        )
        if secret_collectors > 1:
            msg = "A manifest can declare at most one secret-presence collector"
            raise ValueError(msg)
        if secret_collectors and not self.secrets:
            msg = "secret-presence collector requires secret declarations"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _validate_integrations(self) -> Manifest:
        if self.delivery is None and any(
            isinstance(entry, GitHubDeliveryCollector) for entry in self.collectors
        ):
            msg = "GitHub delivery collector requires a delivery configuration"
            raise ValueError(msg)
        if len({entry.identifier for entry in self.collectors}) != len(self.collectors):
            msg = "Collector identifiers must be unique within a manifest"
            raise ValueError(msg)
        if self.delivery is not None and self.identifier is None:
            msg = "Delivery configuration requires a stable manifest identifier"
            raise ValueError(msg)
        security_collectors = [
            entry
            for entry in self.collectors
            if isinstance(
                entry,
                (
                    TrivyCollector,
                    SARIFCollector,
                    CycloneDXCollector,
                    SPDXCollector,
                    GitHubVulnerabilitiesCollector,
                ),
            )
        ]
        if (self.security is not None or security_collectors) and self.identifier is None:
            msg = "Security collectors require a stable manifest identifier"
            raise ValueError(msg)
        legacy_trivy = [
            entry
            for entry in security_collectors
            if isinstance(entry, TrivyCollector) and entry.report_path is None
        ]
        if self.security is not None and len(legacy_trivy) != 1:
            msg = "Security configuration requires exactly one Trivy collector without report_path"
            raise ValueError(msg)
        if self.security is None and legacy_trivy:
            msg = "Trivy collector requires a security configuration or report_path"
            raise ValueError(msg)
        if (
            any(
                isinstance(entry, GitHubVulnerabilitiesCollector)
                and entry.github_repository is None
                for entry in security_collectors
            )
            and self.delivery is None
        ):
            msg = "GitHub vulnerabilities require github_repository or a delivery configuration"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _validate_verification(self) -> Manifest:
        suites = [entry for entry in self.collectors if isinstance(entry, JUnitCollector)]
        if not suites and self.verification is None:
            return self
        if self.identifier is None:
            msg = "Verification configuration requires a stable manifest identifier"
            raise ValueError(msg)
        if self.verification is None:
            if any(suite.report_path is None for suite in suites):
                msg = "JUnit collector requires report_path or a verification configuration"
                raise ValueError(msg)
            return self
        if len(suites) != 1:
            msg = "Verification configuration requires exactly one JUnit collector"
            raise ValueError(msg)
        if suites[0].report_path is not None:
            msg = "Declare the JUnit report path on the collector or verification, not both"
            raise ValueError(msg)
        dependency = self.verification.connection
        targets = (
            connection.target if isinstance(connection, Connection) else connection
            for connection in self.connections
            if not isinstance(connection, Connection)
            or connection.kind is not ConnectionType.contains_diagram
        )
        if dependency is not None and not any(
            (
                isinstance(target, Manifest)
                and dependency.identifier in (target.identifier, target.title)
            )
            or (isinstance(target, ManifestRef) and target.identifier == dependency.identifier)
            for target in targets
        ):
            msg = "Verification connection must refer to an outgoing manifest connection"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _validate_performance(self) -> Manifest:
        k6_collectors = sum(isinstance(entry, K6Collector) for entry in self.collectors)
        if self.performance is None:
            if k6_collectors:
                msg = "k6 collector requires a performance configuration"
                raise ValueError(msg)
            return self
        if self.identifier is None:
            msg = "Performance configuration requires a stable manifest identifier"
            raise ValueError(msg)
        if k6_collectors != 1:
            msg = "Performance configuration requires exactly one k6 collector"
            raise ValueError(msg)
        return self

    @field_serializer("forges")
    def _serialize_forges(self, forges: list[Forge | ForgeRef]) -> list[str]:
        return [str(forge.identifier) for forge in forges]

    @field_serializer("classification")
    def _serialize_classification(self, value: Classification) -> str:
        return value.value

    def framework_identifiers(self) -> list[str]:
        """Return the framework identifier strings for each selected framework."""
        return [framework.framework for framework in self.info.frameworks]

    @override
    def dict(
        self,
        *,
        mode: str = "json",
        include: IncEx | None = None,
        exclude: IncEx | None = None,
        context: Any | None = None,
        by_alias: bool | None = None,
        exclude_unset: bool = False,
        exclude_defaults: bool = False,
        exclude_none: bool = False,
        exclude_computed_fields: bool = False,
        round_trip: bool = False,
        warnings: bool | Literal["none", "warn", "error"] = True,
        fallback: Callable[[Any], Any] | None = None,
        serialize_as_any: bool = False,
        polymorphic_serialization: bool | None = None,
    ) -> builtins.dict[str, Any]:
        """Return a JSON-friendly model dump."""
        return super().model_dump(
            mode=mode,
            include=include,
            exclude=exclude,
            context=context,
            by_alias=True if by_alias is None else by_alias,
            exclude_unset=exclude_unset,
            exclude_defaults=exclude_defaults,
            exclude_none=exclude_none,
            exclude_computed_fields=exclude_computed_fields,
            round_trip=round_trip,
            warnings=warnings,
            fallback=fallback,
            serialize_as_any=serialize_as_any,
            polymorphic_serialization=polymorphic_serialization,
        )

    def to_dict(self) -> builtins.dict[str, Any]:
        """Return a plain dict (JSON-safe) representation of this manifest."""
        import json

        return json.loads(self.model_dump_json(by_alias=True))

    def __str__(self) -> str:
        """Return a string representation of the manifest."""
        languages = ", ".join(item.value for item in self.info.languages)
        deployments = ", ".join(item.id for item in self.info.deployments)
        return f"<{self.title} ({languages}) -> {deployments}>"


_MANIFEST_QUERY_SECTION_MODELS: dict[str, type[BaseModel]] = {
    "delivery": GitHubDelivery,
    "info": Info,
    "other_diagram": OtherDiagram,
    "verification": JUnitVerification,
    "security": TrivySecurity,
    "performance": K6Performance,
}

_MANIFEST_QUERY_FIELD_ALIASES: dict[str, str] = {
    "description": "info.description",
    "version": "info.version",
    "languages": "info.languages",
    "frameworks": "info.frameworks",
    "deployments": "info.deployments",
    "owners": "info.owners",
    "metric_tools": "info.metric_tools",
    "metricTools": "info.metric_tools",
    "docs": "info.docs",
    "website": "info.website",
    "otherDiagram": "other_diagram",
}


def _model_field_name(model: type[BaseModel], field_path_part: str) -> str | None:
    """Return the Python field name for a field name or serialization alias."""
    if field_path_part in model.model_fields:
        return field_path_part

    for field_name, field_info in model.model_fields.items():
        if field_info.serialization_alias == field_path_part:
            return field_name
        aliases = field_info.validation_alias
        if isinstance(aliases, AliasChoices) and field_path_part in aliases.choices:
            return field_name

    return None


def _normalize_manifest_query_path(path: str) -> str:
    """Normalize a query field path to Manifest model field names."""
    cleaned_path = path.replace("__", ".").strip(".")
    if not cleaned_path:
        msg = "Manifest query field paths cannot be empty"
        raise ValueError(msg)

    if cleaned_path in _MANIFEST_QUERY_FIELD_ALIASES:
        return _MANIFEST_QUERY_FIELD_ALIASES[cleaned_path]

    parts = cleaned_path.split(".")
    first_part = parts[0]
    if len(parts) == 1:
        top_level_field = _model_field_name(Manifest, first_part)
        if top_level_field is not None:
            return top_level_field

        section_matches = [
            f"{section_name}.{field_name}"
            for section_name, section_model in _MANIFEST_QUERY_SECTION_MODELS.items()
            if (field_name := _model_field_name(section_model, first_part)) is not None
        ]
        if len(section_matches) == 1:
            return section_matches[0]

        msg = f"Unknown or ambiguous Manifest query field: {path!r}"
        raise ValueError(msg)

    top_level_field = _model_field_name(Manifest, first_part)
    if top_level_field is None:
        msg = f"Unknown Manifest query field: {path!r}"
        raise ValueError(msg)

    if top_level_field not in _MANIFEST_QUERY_SECTION_MODELS:
        msg = f"Manifest query field {top_level_field!r} does not support nested paths"
        raise ValueError(msg)

    section_model = _MANIFEST_QUERY_SECTION_MODELS[top_level_field]
    normalized_parts = [top_level_field]
    for nested_part in parts[1:]:
        nested_field = _model_field_name(section_model, nested_part)
        if nested_field is None:
            msg = f"Unknown Manifest query field: {path!r}"
            raise ValueError(msg)
        normalized_parts.append(nested_field)

    return ".".join(normalized_parts)


def _flatten_manifest_query_where(
    where: Mapping[str, object],
    prefix: str = "",
) -> dict[str, object]:
    """Flatten nested query dictionaries into dot-separated field paths."""
    flattened: dict[str, object] = {}
    for raw_key, value in where.items():
        key = raw_key.replace("__", ".")
        path = f"{prefix}.{key}" if prefix else key
        # Section dictionaries contain criteria. A mapping on a leaf is a
        # serialized field value (for example, one entry in info.docs).
        if (
            isinstance(value, Mapping)
            and _MANIFEST_QUERY_FIELD_ALIASES.get(path, path) in _MANIFEST_QUERY_SECTION_MODELS
        ):
            nested_value = {
                str(nested_key): nested_item for nested_key, nested_item in value.items()
            }
            flattened.update(_flatten_manifest_query_where(nested_value, path))
        else:
            flattened[path] = value

    return flattened


def _manifest_query_value(value: object, context: DocumentReferences | None = None) -> object:
    """Normalize values for stable query comparison."""
    if isinstance(value, Enum):
        return str(value)
    if isinstance(value, (Forge, ForgeRef)):
        return str(value.identifier)
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json", by_alias=True, context=context)
    if isinstance(value, Mapping):
        return {str(key): _manifest_query_value(item, context) for key, item in value.items()}
    if isinstance(value, Sequence) and not isinstance(value, str):
        return [_manifest_query_value(item, context) for item in value]
    return (
        str(value)
        if isinstance(value, (Label, Markdown, Url, SemVer, CalendarVersion, IncrementalVersion))
        else value
    )


def _manifest_query_matches(
    actual: object, expected: object, context: DocumentReferences | None
) -> bool:
    """Return whether a Manifest field value satisfies a query condition."""
    normalized_actual = _manifest_query_value(actual, context)
    normalized_expected = _manifest_query_value(expected, context)

    if isinstance(normalized_actual, list):
        if isinstance(normalized_expected, list):
            return all(expected_item in normalized_actual for expected_item in normalized_expected)
        return normalized_expected in normalized_actual

    return normalized_actual == normalized_expected


def _manifest_query_path_value(manifest: Manifest, path: str) -> object:
    """Read a normalized dot-path from a Manifest instance."""
    current: object = manifest
    for part in path.split("."):
        if current is None:
            return _QUERY_MISSING
        if isinstance(current, BaseModel):
            current = getattr(current, part, _QUERY_MISSING)
            continue
        if isinstance(current, Mapping):
            current_mapping = {str(key): value for key, value in current.items()}
            current = current_mapping.get(part, _QUERY_MISSING)
            continue
        current = getattr(current, part, _QUERY_MISSING)

    return current


type _MemberFilter[T] = T | Sequence[T]


class _ManifestQueryFields(TypedDict, total=False, closed=True):
    """Keyword filters available to manifest authors. Lists match all requested members."""

    identifier: str
    title: str
    icon: str
    classification: Classification
    tags: _MemberFilter[str]
    forges: _MemberFilter[Forge | ForgeRef]
    card_types: _MemberFilter[CardType]
    description: str
    version: Version | str
    owners: str
    languages: _MemberFilter[ProgrammingLanguage]
    frameworks: _MemberFilter[WebFramework]
    deployments: _MemberFilter[DeploymentTarget]
    metric_tools: _MemberFilter[MetricTool]
    docs: _MemberFilter[Link]
    website: _MemberFilter[Link]


_QUERY_FIELDS = TypeAdapter(_ManifestQueryFields)


class ManifestQuery(BaseModel):
    """Filter Manifests by a subset of their Pydantic field values."""

    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )

    where: dict[str, object] = Field(
        default_factory=dict,
        description=(
            "Manifest field filters. Keys may be dot paths such as `info.languages`, "
            "Python-safe paths such as `info__languages`, or common field shorthands "
            "such as `languages` and `owners`."
        ),
    )

    def __init__(
        self,
        where: Mapping[str, object] | None = None,
        **fields: Unpack[_ManifestQueryFields],
    ) -> None:
        """Match typed keyword filters and optional dynamic paths from `where`.

        A sequence on a list field requires every supplied value to match. Dynamic
        paths accept nested mappings and double-underscore or dotted field names.
        """
        flattened = _flatten_manifest_query_where(where or {})
        typed_fields = _QUERY_FIELDS.validate_python(fields, strict=True, extra="forbid")
        flattened.update(typed_fields)
        normalized = {
            _normalize_manifest_query_path(path): _manifest_query_value(value)
            for path, value in flattened.items()
        }
        super().__init__(where=normalized)

    @field_serializer("where")
    def _serialize_where(
        self, where: dict[str, object], info: FieldSerializationInfo
    ) -> dict[str, object]:
        if info.by_alias is False:
            return where
        wire_paths = {"title": "name", "identifier": "manifest_id"}
        return {wire_paths.get(path, path): expected for path, expected in where.items()}

    def matches(self, manifest: Manifest, *, context: DocumentReferences | None = None) -> bool:
        """Return whether *manifest* satisfies every query field condition."""
        for path, expected in self.where.items():
            actual = _manifest_query_path_value(manifest, path)
            if actual is _QUERY_MISSING or not _manifest_query_matches(actual, expected, context):
                return False

        return True

    def filter(
        self, manifests: Sequence[Manifest], *, context: DocumentReferences | None = None
    ) -> list[Manifest]:
        """Return the manifests that match this query, preserving input order."""
        return [manifest for manifest in manifests if self.matches(manifest, context=context)]


class DiagramTheme(StrEnum):
    """Named appearance presets available in Scryr Map."""

    INDUSTRIAL_FOREST = "IndustrialForest"
    LUMINOUS_CRYSTAL = "LightningNeon"
    SCHOLARLY_GRIMOIRE = "ScholarsGrimoire"
    CELESTIAL_OBSERVATORY = "CelestialObservatory"
    PORCELAIN_REVERIE = "PorcelainReverie"
    SUNKEN_SANCTUARY = "SunkenSanctuary"
    VELVET_ORACLE = "VelvetOracle"


class Diagram(BaseModel):
    """A high-level Scryr diagram composed from selected manifests."""

    Query: ClassVar[type[ManifestQuery]] = ManifestQuery
    Theme: ClassVar[type[DiagramTheme]] = DiagramTheme

    model_config = ConfigDict(
        extra="forbid",
        hide_input_in_errors=True,
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )

    title: Label | str = Field(
        default=Label(""),
        validation_alias=AliasChoices("title", "name"),
        serialization_alias="name",
        description="Display title for the diagram",
    )
    description: Markdown | str = Field(
        default=Markdown(""),
        description="Short description of the diagram scope",
    )
    theme: DiagramTheme | None = Field(
        default=None,
        exclude_if=lambda theme: theme is None,
        description="Map appearance preset. Omit to use Luminous Crystal.",
    )
    manifests: list[Manifest] = Field(
        default_factory=list,
        description="Manifest blocks included in this diagram",
    )
    query: ManifestQuery | None = Field(
        default=None,
        description=(
            "Optional Manifest query used as an alternative to explicitly listing manifests"
        ),
    )

    @model_validator(mode="after")
    def _validate_manifest_selection(self) -> Diagram:
        """Ensure diagrams use either explicit manifests or a query, not both."""
        if self.query is not None and self.manifests:
            msg = "Diagram accepts either manifests or query, not both"
            raise ValueError(msg)
        return self

    def resolved_manifests(
        self, manifest_pool: Sequence[Manifest], *, context: DocumentReferences | None = None
    ) -> list[Manifest]:
        """Return explicit manifests or query-selected manifests from *manifest_pool*."""
        if self.query is None:
            return self.manifests
        return self.query.filter(manifest_pool, context=context)

    @override
    def dict(
        self,
        *,
        mode: str = "json",
        include: IncEx | None = None,
        exclude: IncEx | None = None,
        context: Any | None = None,
        by_alias: bool | None = None,
        exclude_unset: bool = False,
        exclude_defaults: bool = False,
        exclude_none: bool = False,
        exclude_computed_fields: bool = False,
        round_trip: bool = False,
        warnings: bool | Literal["none", "warn", "error"] = True,
        fallback: Callable[[Any], Any] | None = None,
        serialize_as_any: bool = False,
        polymorphic_serialization: bool | None = None,
    ) -> builtins.dict[str, Any]:
        """Return a JSON-friendly model dump."""
        return super().model_dump(
            mode=mode,
            include=include,
            exclude=exclude,
            context=context,
            by_alias=True if by_alias is None else by_alias,
            exclude_unset=exclude_unset,
            exclude_defaults=exclude_defaults,
            exclude_none=exclude_none,
            exclude_computed_fields=exclude_computed_fields,
            round_trip=round_trip,
            warnings=warnings,
            fallback=fallback,
            serialize_as_any=serialize_as_any,
            polymorphic_serialization=polymorphic_serialization,
        )

    def to_dict(
        self,
        manifest_pool: Sequence[Manifest] | None = None,
        *,
        context: DocumentReferences | None = None,
    ) -> builtins.dict[str, Any]:
        """Return a JSON-safe diagram, resolving selections and document references."""
        import json

        data = json.loads(self.model_dump_json(by_alias=True, context=context))
        if manifest_pool is not None:
            data["manifests"] = [
                json.loads(manifest.model_dump_json(by_alias=True, context=context))
                for manifest in self.resolved_manifests(manifest_pool, context=context)
            ]
        return data
