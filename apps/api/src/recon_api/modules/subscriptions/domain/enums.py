"""Subscription domain enumerations."""

from enum import StrEnum


class EntitlementValueType(StrEnum):
    """Supported, strictly validated entitlement value shapes."""

    BOOLEAN = "BOOLEAN"
    LIMIT = "LIMIT"


class SubscriptionStatus(StrEnum):
    """Internal access state, independent from any billing provider lifecycle."""

    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
