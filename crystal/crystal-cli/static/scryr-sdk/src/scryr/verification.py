"""Local test evidence sources for the Verification card."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .report_path import validate_report_path


class JUnitVerification(BaseModel):
    """Import a complete JUnit report and optionally associate it with an outgoing edge."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)

    report_path: str = Field(
        alias="reportPath",
        description="Path to the JUnit XML file, relative to the manifest entrypoint",
    )
    connection: str | None = Field(
        default=None,
        min_length=1,
        exclude_if=lambda value: value is None,
        description="Name of the outgoing dependency that this suite verifies",
    )

    _validate_report_path = field_validator("report_path")(validate_report_path)
