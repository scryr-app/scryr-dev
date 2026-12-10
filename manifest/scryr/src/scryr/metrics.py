"""Typed configuration for collecting time-series metrics."""

from __future__ import annotations

from typing import Literal, Self

from pydantic import (
    AliasChoices,
    BaseModel,
    ConfigDict,
    Field,
    HttpUrl,
    field_validator,
    model_validator,
)


class _MetricsModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid", populate_by_name=True, serialize_by_alias=True, validate_default=True
    )


class PrometheusSource(_MetricsModel):
    """Prometheus-compatible server base URL and optional bearer token environment variable."""

    kind: Literal["prometheus"] = "prometheus"
    endpoint: HttpUrl
    token_env: str | None = Field(
        default=None,
        alias="tokenEnv",
        max_length=256,
        pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        exclude_if=lambda value: value is None,
    )

    @field_validator("endpoint")
    @classmethod
    def _validate_endpoint(cls, endpoint: HttpUrl) -> HttpUrl:
        if any(
            value is not None
            for value in (endpoint.username, endpoint.password, endpoint.query, endpoint.fragment)
        ):
            msg = "Use a server base URL and supply credentials through token_env"
            raise ValueError(msg)
        return endpoint


class UpperLimit(_MetricsModel):
    """The latest measured value passes when it is at or below this limit."""

    value: float = Field(allow_inf_nan=False, strict=True)


class MetricQuery(_MetricsModel):
    """A PromQL expression returning a single series for a card tile."""

    identifier: str = Field(
        min_length=1,
        max_length=128,
        pattern=r"\S",
        validation_alias=AliasChoices("identifier", "name"),
        serialization_alias="name",
    )
    expression: str = Field(min_length=1, max_length=4096, pattern=r"\S")
    unit: str = Field(min_length=1, max_length=32, pattern=r"^\S+$")
    threshold: UpperLimit | None = Field(default=None, exclude_if=lambda value: value is None)


class MetricsConfiguration(_MetricsModel):
    """A bounded range query configuration for one environment."""

    source: PrometheusSource
    environment: str = Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
    queries: list[MetricQuery] = Field(min_length=1, max_length=10)
    window_seconds: int = Field(default=1800, alias="windowSeconds", ge=1, le=604800, strict=True)
    step_seconds: int = Field(default=60, alias="stepSeconds", ge=1, le=604800, strict=True)
    timeout_seconds: int = Field(default=10, alias="timeoutSeconds", ge=1, le=30, strict=True)

    @model_validator(mode="after")
    def _validate_range(self) -> Self:
        if not self.step_seconds <= self.window_seconds <= self.step_seconds * 1000:
            msg = "window_seconds must contain between 1 and 1000 query steps"
            raise ValueError(msg)
        if self.window_seconds % self.step_seconds:
            msg = "window_seconds must be a multiple of step_seconds"
            raise ValueError(msg)
        if len({query.identifier for query in self.queries}) != len(self.queries):
            msg = "Metric query identifiers must be unique within a collector"
            raise ValueError(msg)
        return self
