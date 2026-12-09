"""Deployment environments available when executing a Scryr manifest."""

from enum import StrEnum


class Environment(StrEnum):
    """Select the deployment represented by a manifest execution."""

    DEV = "dev"
    STAGING = "staging"
    QA = "qa"
    PROD = "prod"
