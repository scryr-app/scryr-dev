"""Provider-specific Pydantic declarations for the local collector runner."""

from enum import StrEnum
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from .delivery import GitHubRepository  # noqa: TC001 - Pydantic resolves this field at runtime.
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
JUnitLabel = Annotated[str, Field(min_length=1, max_length=256, pattern=r"\S")]
PublicEnvironmentMap = Annotated[
    dict[EnvironmentVariableName, EnvironmentVariableName], Field(max_length=256)
]


class NamedCollector(BaseModel):
    """Shared identity and optional watch schedule for local collectors."""

    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        validate_default=True,
    )
    name: str = Field(min_length=1, max_length=256, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:/-]*$")
    every_seconds: int | None = Field(default=None, ge=1, le=31536000, strict=True)


class _LocalCollector(NamedCollector):
    # The wire contract includes a null tokenEnv for providers without credentials.
    token_env: None = None


class _ReportCollector(_LocalCollector):
    report_path: ReportPath


class GitHubDeliveryCollector(NamedCollector):
    """Collect GitHub delivery evidence using the manifest's delivery configuration."""

    provider: Literal[CollectorProvider.github_delivery] = CollectorProvider.github_delivery
    token_env: EnvironmentVariableName | None = None


class JUnitCollector(_LocalCollector):
    """Collect a JUnit report. Omit the path to use the manifest's verification report."""

    provider: Literal[CollectorProvider.junit] = CollectorProvider.junit
    report_path: ReportPath | None = Field(default=None, exclude_if=lambda value: value is None)
    label: JUnitLabel | None = Field(default=None, exclude_if=lambda value: value is None)


class TrivyCollector(_LocalCollector):
    """Collect a Trivy scan. Omit the path to use the manifest's security report."""

    provider: Literal[CollectorProvider.trivy] = CollectorProvider.trivy
    report_path: ReportPath | None = Field(default=None, exclude_if=lambda value: value is None)


class HealthCollector(_ReportCollector):
    """Collect lint, type-check, and test statuses from a local health report."""

    provider: Literal[CollectorProvider.health] = CollectorProvider.health


class SARIFCollector(_ReportCollector):
    """Collect security findings from a SARIF report."""

    provider: Literal[CollectorProvider.sarif] = CollectorProvider.sarif


class CycloneDXCollector(_ReportCollector):
    """Collect a CycloneDX software bill of materials."""

    provider: Literal[CollectorProvider.cyclonedx] = CollectorProvider.cyclonedx


class SPDXCollector(_ReportCollector):
    """Collect an SPDX software bill of materials."""

    provider: Literal[CollectorProvider.spdx] = CollectorProvider.spdx


class SettingsCollector(_ReportCollector):
    """Collect settings and optionally map public variable names to canonical names."""

    provider: Literal[CollectorProvider.settings] = CollectorProvider.settings
    public_env_vars: PublicEnvironmentMap | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class GitHubVulnerabilitiesCollector(NamedCollector):
    """Collect repository alerts. Defaults to Dependabot in the delivery repository."""

    provider: Literal[CollectorProvider.github_vulnerabilities] = (
        CollectorProvider.github_vulnerabilities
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

    provider: Literal[CollectorProvider.k6] = CollectorProvider.k6


class SecretPresenceCollector(_LocalCollector):
    """Report presence of the manifest's declared secret requirements."""

    provider: Literal[CollectorProvider.secret_presence] = CollectorProvider.secret_presence


type ProviderCollector = (
    GitHubDeliveryCollector
    | HealthCollector
    | JUnitCollector
    | K6Collector
    | SecretPresenceCollector
    | SettingsCollector
    | TrivyCollector
    | SARIFCollector
    | CycloneDXCollector
    | SPDXCollector
    | GitHubVulnerabilitiesCollector
)
