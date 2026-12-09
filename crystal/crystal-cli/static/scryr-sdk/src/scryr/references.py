"""Typed names for forward references in a Scryr document."""

import hashlib
from dataclasses import dataclass
from typing import TYPE_CHECKING, Annotated

from pydantic import BaseModel, ConfigDict, Field

if TYPE_CHECKING:
    from .environment import Environment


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
    environment: Environment | None = None

    def diagram_identifier(self, identifier: str) -> str:
        """Resolve a child diagram within the document's deployment."""
        if self.environment is None:
            return identifier
        return f"{identifier}@{self.environment}"

    def manifest_identifier(self, identifier: str) -> str:
        """Scope an observation identity to the document's deployment."""
        return self._scoped_identifier(identifier, ":environment:", 256)

    def local_service_identifier(self, identifier: str) -> str:
        """Scope a local runner service identity to the document's deployment."""
        return self._scoped_identifier(identifier, ".environment.", 128)

    def _scoped_identifier(self, identifier: str, separator: str, maximum: int) -> str:
        if self.environment is None:
            return identifier
        suffix = f"{separator}{self.environment}"
        base_limit = maximum - len(suffix)
        if len(identifier) > base_limit:
            digest = hashlib.sha256(identifier.encode()).hexdigest()
            prefix_limit = base_limit - len(digest) - 1
            identifier = f"{identifier[:prefix_limit]}-{digest}"
        return f"{identifier}{suffix}"
