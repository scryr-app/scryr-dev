"""Local k6 evidence source for the Performance card."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from .report_path import validate_report_path


class K6Performance(BaseModel):
    """Import a k6 end-of-test summary for one scenario and environment."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)

    report_path: str = Field(
        alias="reportPath",
        description="Path to the k6 JSON summary, relative to the manifest entrypoint",
    )
    scenario: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)]
    environment: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)
    ]

    _validate_report_path = field_validator("report_path")(validate_report_path)
