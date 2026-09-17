"""Stable reconciliation and anomaly vocabularies."""

from enum import StrEnum


class ReconciliationRunStatus(StrEnum):
    """Lifecycle of one durable Shift reconciliation run."""

    RUNNING = "RUNNING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


class ReconciliationAnomalyType(StrEnum):
    """Explainable anomaly rules delivered by VS03-001."""

    SALE_WITHOUT_PAYMENT = "SALE_WITHOUT_PAYMENT"
    PAYMENT_WITHOUT_SALE = "PAYMENT_WITHOUT_SALE"
    POSSIBLE_DUPLICATE_PAYMENT = "POSSIBLE_DUPLICATE_PAYMENT"
    CONFIRMED_DUPLICATE_PAYMENT = "CONFIRMED_DUPLICATE_PAYMENT"
    PAYMENT_AMOUNT_MISMATCH = "PAYMENT_AMOUNT_MISMATCH"
    DECLARED_METHOD_MISMATCH = "DECLARED_METHOD_MISMATCH"


class ReconciliationAnomalyStatus(StrEnum):
    """Resolution state available in this backend foundation."""

    OPEN = "OPEN"
    RESOLVED = "RESOLVED"


class EvidenceMethodSource(StrEnum):
    """Authoritative normalized source selected for method comparison."""

    HUMAN_REVIEW = "HUMAN_REVIEW"
    OCR = "OCR"
