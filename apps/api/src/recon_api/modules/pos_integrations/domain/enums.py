"""Enums for external point-of-sale integrations."""

from enum import StrEnum


class PosConnectionMode(StrEnum):
    """How Qadra receives data from an external POS."""

    API = "API"
    CSV = "CSV"
    MANUAL = "MANUAL"


class PosIntegrationStatus(StrEnum):
    """Lifecycle state for a POS integration."""

    ACTIVE = "ACTIVE"
    PAUSED = "PAUSED"


class ExternalSaleMatchSource(StrEnum):
    """Provenance for a payment-to-external-sale association."""

    MANUAL = "MANUAL"
    AUTO = "AUTO"
