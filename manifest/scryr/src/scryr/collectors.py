"""Provider-specific Pydantic declarations for the local collector runner."""

from __future__ import annotations

from enum import StrEnum
from json import dumps
from typing import TYPE_CHECKING, Annotated, Literal

from pydantic import (
    AfterValidator,
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    WithJsonSchema,
    model_validator,
)
from pydantic.alias_generators import to_camel

from .delivery import GitHubRepository  # noqa: TC001 - Pydantic resolves this field at runtime.
from .jobs import Dag, JUnitReport
from .metrics import MetricQuery, MetricsConfiguration, PrometheusSource
from .report_path import validate_report_path


class CollectorProvider(StrEnum):
    """Evidence sources supported by the local collector runner."""

    github_delivery = "github-delivery"
    health = "health"
    junit = "junit"
    k6 = "k6"
    metrics = "metrics"
    secret_presence = "secret-presence"  # noqa: S105 - public provider identifier
    settings = "settings"
    trivy = "trivy"
    sarif = "sarif"
    cyclonedx = "cyclonedx"
    spdx = "spdx"
    github_vulnerabilities = "github-vulnerabilities"


class GitHubAlertStream(StrEnum):
    """Supported GitHub vulnerability alert streams."""

    dependabot = "dependabot"
    code_scanning = "code-scanning"


EnvironmentVariableName = Annotated[
    str, Field(min_length=1, max_length=256, pattern=r"^[A-Za-z_][A-Za-z0-9_]*$")
]


ReportPath = Annotated[str, AfterValidator(validate_report_path)]
JUnitTitle = Annotated[str, Field(min_length=1, max_length=256, pattern=r"\S")]
PublicEnvironmentMap = Annotated[
    dict[EnvironmentVariableName, EnvironmentVariableName], Field(max_length=256)
]


class _Collector(BaseModel):
    """Shared identity and optional watch schedule for local collectors."""

    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )
    identifier: str = Field(
        min_length=1,
        max_length=256,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$",
        validation_alias=AliasChoices("identifier", "name"),
        serialization_alias="name",
        description="Stable collector identifier used by scryr collect",
    )
    every_seconds: int | None = Field(default=None, ge=1, le=31536000, strict=True)


class _LocalCollector(_Collector):
    # The wire contract includes a null tokenEnv for providers without credentials.
    token_env: None = Field(default=None, init=False, frozen=True)


class _ReportCollector(_LocalCollector):
    report_path: ReportPath


class GitHubDeliveryCollector(_Collector):
    """Collect GitHub delivery evidence using the manifest's delivery configuration."""

    provider: Literal[CollectorProvider.github_delivery] = Field(
        default=CollectorProvider.github_delivery, init=False, frozen=True
    )
    token_env: EnvironmentVariableName | None = None


class JUnitCollector(_LocalCollector):
    """Collect a JUnit report. Omit the path to use the manifest's verification report."""

    provider: Literal[CollectorProvider.junit] = Field(
        default=CollectorProvider.junit, init=False, frozen=True
    )
    report_path: ReportPath | None = Field(default=None, exclude_if=lambda value: value is None)
    job: (
        Annotated[
            Dag[JUnitReport],
            PlainSerializer(lambda ref: ref.name, return_type=str),
            WithJsonSchema({"type": "string"}),
        ]
        | None
    ) = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def _job_or_path(self) -> JUnitCollector:
        if self.job is not None and self.report_path is not None:
            msg = "Declare either job or report_path"
            raise ValueError(msg)
        return self

    title: JUnitTitle | None = Field(
        default=None,
        serialization_alias="label",
        exclude_if=lambda value: value is None,
        description="Display title for this test report",
    )

    @model_validator(mode="before")
    @classmethod
    def _read_wire_title(cls, value: object) -> object:
        """Read the display label from a wire payload with a collector identifier."""
        if isinstance(value, dict) and "name" in value and isinstance(value.get("job"), str):
            value = {**value, "job": Dag[JUnitReport](name=value["job"])}
        if not isinstance(value, dict) or not value.keys() >= {"name", "label"} or "title" in value:
            return value
        canonical = value.copy()
        canonical["title"] = canonical.pop("label")
        return canonical


class TrivyCollector(_LocalCollector):
    """Collect a Trivy scan. Omit the path to use the manifest's security report."""

    provider: Literal[CollectorProvider.trivy] = Field(
        default=CollectorProvider.trivy, init=False, frozen=True
    )
    report_path: ReportPath | None = Field(default=None, exclude_if=lambda value: value is None)


class HealthCollector(_ReportCollector):
    """Collect lint, type-check, and test statuses from a local health report."""

    provider: Literal[CollectorProvider.health] = Field(
        default=CollectorProvider.health, init=False, frozen=True
    )


class SARIFCollector(_ReportCollector):
    """Collect security findings from a SARIF report."""

    provider: Literal[CollectorProvider.sarif] = Field(
        default=CollectorProvider.sarif, init=False, frozen=True
    )


class CycloneDXCollector(_ReportCollector):
    """Collect a CycloneDX software bill of materials."""

    provider: Literal[CollectorProvider.cyclonedx] = Field(
        default=CollectorProvider.cyclonedx, init=False, frozen=True
    )


class SPDXCollector(_ReportCollector):
    """Collect an SPDX software bill of materials."""

    provider: Literal[CollectorProvider.spdx] = Field(
        default=CollectorProvider.spdx, init=False, frozen=True
    )


class SettingsCollector(_ReportCollector):
    """Collect settings and optionally map public variable names to canonical names."""

    provider: Literal[CollectorProvider.settings] = Field(
        default=CollectorProvider.settings, init=False, frozen=True
    )
    public_env_vars: PublicEnvironmentMap | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class GitHubVulnerabilitiesCollector(_Collector):
    """Collect repository alerts. Defaults to Dependabot in the delivery repository."""

    provider: Literal[CollectorProvider.github_vulnerabilities] = Field(
        default=CollectorProvider.github_vulnerabilities, init=False, frozen=True
    )
    token_env: EnvironmentVariableName | None = None
    github_repository: GitHubRepository | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    github_alerts: GitHubAlertStream | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    github_path: ReportPath | None = Field(default=None, exclude_if=lambda value: value is None)


class K6Collector(_LocalCollector):
    """Collect the report selected by the manifest's k6 performance configuration."""

    provider: Literal[CollectorProvider.k6] = Field(
        default=CollectorProvider.k6, init=False, frozen=True
    )


class SecretPresenceCollector(_LocalCollector):
    """Report presence of the manifest's declared secret requirements."""

    provider: Literal[CollectorProvider.secret_presence] = Field(
        default=CollectorProvider.secret_presence, init=False, frozen=True
    )


class MetricsCollector(_LocalCollector):
    """Read live performance metrics from a Prometheus-compatible backend."""

    provider: Literal[CollectorProvider.metrics] = Field(
        default=CollectorProvider.metrics, init=False, frozen=True
    )
    metrics: MetricsConfiguration

    if TYPE_CHECKING:

        def __init__(  # noqa: PLR0913
            self,
            *,
            identifier: str,
            source: PrometheusSource,
            environment: str,
            queries: list[MetricQuery],
            every_seconds: int | None = None,
            window_seconds: int = 1800,
            step_seconds: int = 60,
            timeout_seconds: int = 10,
        ) -> None:
            """Define queries that share a source, environment, and time window."""

    @model_validator(mode="before")
    @classmethod
    def _collect_metrics_options(cls, value: object) -> object:
        """Accept the flat authoring declaration and the serialized metrics section."""
        if not isinstance(value, dict):
            return value
        options = {key: value[key] for key in MetricsConfiguration.model_fields if key in value}
        if not options:
            return value
        if "metrics" in value:
            msg = "Supply metrics options once, either as fields or in the metrics section"
            raise ValueError(msg)
        return {
            **{key: item for key, item in value.items() if key not in options},
            "metrics": options,
        }

    @classmethod
    def http(
        cls, *, identifier: str, source: PrometheusSource, environment: str, job: str
    ) -> MetricsCollector:
        """Use the standard HTTP server histogram as translated by Prometheus."""
        labels = f"job={dumps(job, ensure_ascii=False)}"
        metric = "http_server_request_duration_seconds"
        total = f"sum(rate({metric}_count{{{labels}}}[5m]))"
        errors = f'sum(rate({metric}_count{{{labels},http_response_status_code=~"5.."}}[5m]))'
        return cls(
            identifier=identifier,
            source=source,
            environment=environment,
            queries=[
                MetricQuery(
                    identifier="p95 latency",
                    expression=(
                        f"histogram_quantile(0.95, "
                        f"sum by (le) (rate({metric}_bucket{{{labels}}}[5m])))"
                    ),
                    unit="s",
                ),
                MetricQuery(identifier="Request rate", expression=total, unit="{request}/s"),
                MetricQuery(
                    identifier="Server error rate",
                    expression=f"100 * (({errors} or (0 * {total})) / {total})",
                    unit="%",
                ),
            ],
        )


type CollectorDeclaration = Annotated[
    GitHubDeliveryCollector
    | HealthCollector
    | JUnitCollector
    | K6Collector
    | MetricsCollector
    | SecretPresenceCollector
    | SettingsCollector
    | TrivyCollector
    | SARIFCollector
    | CycloneDXCollector
    | SPDXCollector
    | GitHubVulnerabilitiesCollector,
    Field(discriminator="provider"),
]
