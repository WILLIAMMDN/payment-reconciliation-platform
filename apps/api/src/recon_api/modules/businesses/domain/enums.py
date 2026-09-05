"""Business membership roles."""

from enum import StrEnum


class BusinessRole(StrEnum):
    """Initial product roles without an enterprise RBAC hierarchy."""

    OWNER = "OWNER"
    ADMIN = "ADMIN"
    WORKER = "WORKER"
