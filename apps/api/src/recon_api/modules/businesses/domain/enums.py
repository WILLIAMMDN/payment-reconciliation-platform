"""Canonical business context enums."""

from enum import StrEnum


class BusinessRole(StrEnum):
    """Initial product roles without an enterprise RBAC hierarchy."""

    OWNER = "OWNER"
    ADMIN = "ADMIN"
    WORKER = "WORKER"


class BusinessOperatingMode(StrEnum):
    """Product operating context, intentionally separate from authorization roles."""

    SOLO = "SOLO"
    TEAM = "TEAM"
