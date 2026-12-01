"""Validation shared by local evidence sources."""

from pathlib import PurePosixPath, PureWindowsPath


def validate_report_path(value: str) -> str:
    """Accept only file paths relative to the manifest entrypoint."""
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
        msg = "Report path must be a relative file path within the manifest directory"
        raise ValueError(msg)
    return value
