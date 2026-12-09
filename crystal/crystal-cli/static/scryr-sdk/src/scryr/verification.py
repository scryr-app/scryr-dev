"""Local test evidence sources for the Verification card."""

from typing import TYPE_CHECKING, Never

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

from .references import ManifestRef
from .report_path import validate_report_path

if TYPE_CHECKING:
    from pydantic import ModelWrapValidatorHandler


class JUnitVerification(BaseModel):
    """Import a complete JUnit report and optionally associate it with an outgoing edge."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)

    report_path: str = Field(
        alias="reportPath",
        description="Path to the JUnit XML file, relative to the manifest entrypoint",
    )
    connection: ManifestRef | None = Field(
        default=None,
        exclude_if=lambda value: value is None,
        description="Name of the outgoing dependency that this suite verifies",
    )

    _validate_report_path = field_validator("report_path")(validate_report_path)

    def __init__(
        self, *, report_path: str, connection: ManifestRef | None = None, **extra: Never
    ) -> None:
        """Associate evidence with the named target of an outgoing edge."""
        if isinstance(connection, str):
            msg = "Use ManifestRef for the verified connection"
            raise TypeError(msg)
        super().__init__(report_path=report_path, connection=connection, **extra)

    @model_validator(mode="wrap")
    @classmethod
    def _read_wire_report(
        cls, value: object, handler: ModelWrapValidatorHandler[JUnitVerification]
    ) -> JUnitVerification:
        if isinstance(value, dict):
            value = dict(value)
            if "reportPath" in value and "report_path" not in value:
                value["report_path"] = value.pop("reportPath")
            if "report_path" not in value:
                msg = "JUnit verification requires a report path"
                raise ValueError(msg)
            if isinstance(connection := value.get("connection"), str):
                value["connection"] = ManifestRef(name=connection)
        return handler(value)

    @field_serializer("connection")
    def _serialize_connection(self, value: ManifestRef | None) -> str | None:
        return value.name if value is not None else None
