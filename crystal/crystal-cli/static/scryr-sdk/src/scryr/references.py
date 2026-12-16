"""Typed identifiers for forward references in a Scryr document."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from pydantic import AliasChoices, BaseModel, ConfigDict, Field, PrivateAttr, model_validator

from .environment import Environment

if TYPE_CHECKING:
    from pydantic import ModelWrapValidatorHandler


class _Reference(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, serialize_by_alias=True)


class DiagramRef(_Reference):
    """Reference a public diagram by its declared variable identifier."""

    identifier: str = Field(
        min_length=1,
        pattern=r"^\S+$",
    )


class ManifestRef(_Reference):
    """Reference a block by its stable identifier before it has been declared."""

    identifier: str = Field(
        pattern=r"\S",
        validation_alias=AliasChoices("identifier", "name"),
        serialization_alias="name",
    )
    _wire_title: bool = PrivateAttr(default=False)

    @classmethod
    def from_wire_title(cls, title: str) -> ManifestRef:
        """Decode an already-resolved title from generated JSON."""
        return cls.model_validate({"name": title})

    @model_validator(mode="wrap")
    @classmethod
    def _read_legacy_title(
        cls, value: object, handler: ModelWrapValidatorHandler[ManifestRef]
    ) -> ManifestRef:
        reference = handler(value)
        if isinstance(value, dict) and "name" in value and "identifier" not in value:
            reference._wire_title = True
        return reference


class ForgeRef(_Reference):
    """Reference a forge by its identifier before it has been declared."""

    identifier: str = Field(
        pattern=r"\S",
        validation_alias=AliasChoices("identifier", "name"),
        serialization_alias="name",
    )


@dataclass(frozen=True)
class DocumentReferences:
    """Names available when serializing one loaded module."""

    diagram_identifiers: dict[int, str]
    environment: Environment | None = None
    manifest_identifiers: dict[str, set[str]] = field(default_factory=dict)
    manifest_titles: set[str] = field(default_factory=set)

    def manifest_title(self, reference: ManifestRef) -> str:
        """Resolve an authored identifier to the block title used in serialized connections."""
        if not reference._wire_title:
            titles = self.manifest_identifiers.get(reference.identifier)
            if titles:
                if len(titles) == 1:
                    return next(iter(titles))
                msg = f"ambiguous manifest identifier {reference.identifier!r}"
                raise ValueError(msg)
        if reference.identifier in self.manifest_titles:
            return reference.identifier
        msg = f"unknown manifest {reference.identifier!r}"
        raise ValueError(msg)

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
        # Local controls target the services registered by the default workstation runner.
        if self.environment is Environment.LOCAL:
            return identifier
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
