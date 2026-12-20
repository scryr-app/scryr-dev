"""Typed declarations for trusted collector jobs in isolated Linux guests."""

from __future__ import annotations

import inspect
import os
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import TYPE_CHECKING, NamedTuple, get_type_hints

from pydantic import BaseModel, ConfigDict, PositiveInt

from scryr.report_path import validate_report_path

if TYPE_CHECKING:
    from collections.abc import Callable

    from scryr.manifest import Forge

FilePath = Path


class Cache(StrEnum):
    """Reuse deterministic results or request a fresh observation."""

    AUTO = "auto"
    NEVER = "never"


class Network(StrEnum):
    """Guest connectivity policy."""

    LOOPBACK = "loopback"


@dataclass(frozen=True)
class MicroVM:
    """Linux job resources and toolchain."""

    forge: Forge
    base: str
    cpus: PositiveInt
    memory_mib: PositiveInt
    timeout_seconds: PositiveInt
    network: Network = Network.LOOPBACK

    def __post_init__(self) -> None:
        """Check limits before planning."""
        if any(
            type(v) is not int or v < 1 for v in (self.cpus, self.memory_mib, self.timeout_seconds)
        ):
            msg = "VM limits must be positive integers"
            raise ValueError(msg)
        if self.network is not Network.LOOPBACK or not self.base.strip():
            msg = "Jobs require a base image and guest-only loopback"
            raise ValueError(msg)


class DirectoryArtifact(BaseModel):
    """A job output directory or a guest-local copy of one."""

    model_config = ConfigDict(frozen=True, extra="forbid")
    path: Path


class JUnitReport(BaseModel):
    """Test evidence and the original runner status."""

    model_config = ConfigDict(frozen=True, extra="forbid")
    path: Path
    exit_code: int


class Dag[T](BaseModel):
    """A local plan reference with a statically checked output type."""

    model_config = ConfigDict(frozen=True, extra="forbid")
    name: str


def dag[T](fn: Callable[[], T]) -> Dag[T]:
    """Declare a graph to compile from source without executing its body."""
    if inspect.signature(fn).parameters or get_type_hints(fn).get("return") is not JUnitReport:
        msg = "Collector DAG must take no arguments and return JUnitReport"
        raise ValueError(msg)
    return Dag[T](name=inspect.unwrap(fn).__name__)


@dataclass(frozen=True)
class Job:
    """Runtime metadata attached to the original function."""

    vm: MicroVM
    cache: Cache


def job[**P, T](
    *, vm: MicroVM, cache: Cache = Cache.AUTO
) -> Callable[[Callable[P, T]], Callable[P, T]]:
    """Declare a job while preserving the body and signature for the guest."""

    def register(fn: Callable[P, T]) -> Callable[P, T]:
        vars(fn)["__scryr_job__"] = Job(vm, cache)
        return fn

    return register


def source(path: str) -> FilePath:
    """Mark a manifest-relative input for the compiler."""
    return Path(validate_report_path(path))


class _Output:
    @staticmethod
    def file(name: str) -> Path:
        """Reserve a fresh guest-local file path."""
        root = Path(os.environ["SCRYR_JOB_OUTPUT"]).resolve(strict=True)
        path = root / validate_report_path(name)
        if not path.resolve().is_relative_to(root) or path.exists() or path.is_symlink():
            msg = "Output must be a fresh path beneath the job directory"
            raise ValueError(msg)
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    @classmethod
    def directory(cls, name: str) -> Path:
        """Create an empty guest-local output directory."""
        path = cls.file(name)
        path.mkdir()
        return path


output = _Output()


class CommandResult(NamedTuple):
    """Command status for jobs that handle failures explicitly."""

    exit_code: int


def run(argv: list[str], *, env: dict[str, str] | None = None, check: bool = True) -> CommandResult:
    """Run a guest tool directly, inheriting the worker's output streams."""
    import subprocess

    if "SCRYR_JOB_OUTPUT" not in os.environ:
        msg = "run() is only available in a job worker"
        raise RuntimeError(msg)
    result = subprocess.run(argv, env={**os.environ, **(env or {})}, check=check)  # noqa: S603
    return CommandResult(result.returncode)
