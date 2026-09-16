"""Canonical business context enums."""

from enum import StrEnum


class BusinessRole(StrEnum):
    """Initial product roles without an enterprise RBAC hierarchy."""

    OWNER = "OWNER"
    ADMIN = "ADMIN"
    WORKER = "WORKER"


class MembershipStatus(StrEnum):
    """Whether a membership may currently authorize business requests."""

    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"


class InvitationStatus(StrEnum):
    """Lifecycle states for a one-time business invitation."""

    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    REVOKED = "REVOKED"
    EXPIRED = "EXPIRED"


class BusinessOperatingMode(StrEnum):
    """Product operating context, intentionally separate from authorization roles."""

    SOLO = "SOLO"
    TEAM = "TEAM"


class BusinessWorkflowMode(StrEnum):
    """Product capability boundary, intentionally separate from membership roles and plans."""

    FULL = "FULL"
    DIGITAL_ONLY = "DIGITAL_ONLY"
