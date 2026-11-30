"""Local test evidence sources for the Verification card."""

from pathlib import PurePosixPath, PureWindowsPath

from pydantic import BaseModel, ConfigDict, Field, field_validator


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

    @field_validator("report_path")
    @classmethod
    def _validate_report_path(cls, value: str) -> str:
        path = PurePosixPath(value)
        if (
            not value.strip()
            or not path.parts
            or path.is_absolute()
            or ".." in path.parts
            or PureWindowsPath(value).drive
            or "\\" in value
            or "\0" in value
        ):
            msg = "JUnit report path must be a relative file path within the manifest directory"
            raise ValueError(msg)
        return value
