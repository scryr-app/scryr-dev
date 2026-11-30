"""Local vulnerability evidence sources for the Security card."""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .report_path import validate_report_path


class TrivySecurity(BaseModel):
    """Import a Trivy vulnerability report for a source revision."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)

    report_path: str = Field(
        alias="reportPath",
        description="Path to the Trivy JSON file, relative to the manifest entrypoint",
    )

    _validate_report_path = field_validator("report_path")(validate_report_path)
