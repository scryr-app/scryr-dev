"""Check typed Forge declarations against the serialized mise input."""

import pytest
from pydantic import ValidationError

from scryr import Forge, ForgePythonSettings, ForgeSettings, ForgeTask, ForgeTaskConfig


def test_forge_task_config_and_nested_settings() -> None:
    """Omitted settings defer to mise while explicit false values survive."""
    forge = Forge(
        identifier="test",
        min_version="2026.9.5",
        task_config=ForgeTaskConfig(dir="{{config_root}}"),
        settings=ForgeSettings(
            jobs=2, quiet=False, python=ForgePythonSettings(uv_venv_auto="create|source")
        ),
        tasks={"test": ForgeTask(run="pytest")},
    )
    config = forge.to_mise_dict()
    assert config["settings"] == {
        "jobs": 2,
        "quiet": False,
        "python": {"uv_venv_auto": "create|source"},
    }
    assert config["min_version"] == "2026.9.5"
    assert config["task_config"] == {"dir": "{{config_root}}"}
    assert config["tasks"]["test"]["run"] == "pytest"


def test_existing_settings_support_extra_backends_and_validate_known_keys() -> None:
    """Keep backend options while checking the same constraints on both authoring paths."""
    settings = {"cargo": {"binstall": True}, "experimental": False}
    assert Forge(settings=settings).to_dict()["settings"] == settings
    assert Forge().to_dict()["settings"] == {}
    assert "task_config" not in Forge().to_dict()
    with pytest.raises(ValidationError, match="jobs"):
        Forge(settings={"jobs": 0})
    with pytest.raises(ValidationError, match="jobs"):
        ForgeSettings(jobs=0)
