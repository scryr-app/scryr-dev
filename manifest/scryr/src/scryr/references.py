"""Typed names for forward references in a Scryr document."""

from dataclasses import dataclass
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field


class _Reference(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class DiagramRef(_Reference):
    """Reference a public diagram by its declared variable identifier."""

    identifier: Annotated[str, Field(min_length=1, pattern=r"^\S+$")]


class ManifestRef(_Reference):
    """Reference a block by its display name before it has been declared."""

    name: Annotated[str, Field(pattern=r"\S")]


class ForgeRef(_Reference):
    """Reference a forge by its display name before it has been declared."""

    name: Annotated[str, Field(pattern=r"\S")]


@dataclass(frozen=True)
class DocumentReferences:
    """Names available when serializing one loaded module."""

    diagram_identifiers: dict[int, str]
