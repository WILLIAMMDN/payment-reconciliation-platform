"""Typed reconciliation facts, runs, and anomaly snapshots."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.reconciliation.domain.enums import (
    EvidenceMethodSource,
    ReconciliationAnomalyStatus,
    ReconciliationAnomalyType,
    ReconciliationRunStatus,
)

type AnomalyDetailValue = str | list[str]


@dataclass(frozen=True, slots=True)
class SaleFact:
    """Sale state relevant to one Shift snapshot."""

    id: UUID
    total_amount: Decimal
    currency: str
    status: str


@dataclass(frozen=True, slots=True)
class PaymentFact:
    """Payment state relevant to one Shift snapshot."""

    id: UUID
    method: str
    amount: Decimal
    currency: str
    verification_status: str
    duplicate_status: str


@dataclass(frozen=True, slots=True)
class AllocationFact:
    """Persisted allocation touching a Sale or Payment in the Shift."""

    payment_id: UUID
    sale_id: UUID
    allocated_amount: Decimal
    currency: str


@dataclass(frozen=True, slots=True)
class DuplicateCandidateFact:
    """One existing duplicate-engine candidate touching a Shift Payment."""

    id: UUID
    payment_a_id: UUID
    payment_b_id: UUID
    signals: tuple[str, ...]
    status: str


@dataclass(frozen=True, slots=True)
class EvidenceMethodFact:
    """Latest authoritative evidence method selected for a Payment."""

    payment_id: UUID
    evidence_id: UUID
    method: str | None
    source: EvidenceMethodSource


@dataclass(frozen=True, slots=True)
class ReconciliationSourceSnapshot:
    """All source facts read by one PostgreSQL statement snapshot."""

    shift_id: UUID
    sales: tuple[SaleFact, ...]
    payments: tuple[PaymentFact, ...]
    allocations: tuple[AllocationFact, ...]
    duplicate_candidates: tuple[DuplicateCandidateFact, ...]
    evidence_methods: tuple[EvidenceMethodFact, ...]
    cash_close_difference: Decimal | None


@dataclass(frozen=True, slots=True)
class AnomalyDraft:
    """Pure detector output before durable identity is assigned."""

    type: ReconciliationAnomalyType
    sale_id: UUID | None = None
    payment_id: UUID | None = None
    related_payment_id: UUID | None = None
    expected_amount: Decimal | None = None
    observed_amount: Decimal | None = None
    currency: str | None = None
    details: dict[str, AnomalyDetailValue] | None = None


@dataclass(frozen=True, slots=True)
class ReconciliationRun:
    """Durable metadata for an immutable completed snapshot."""

    id: UUID
    business_id: UUID
    shift_id: UUID
    status: ReconciliationRunStatus
    started_at: datetime
    completed_at: datetime | None
    created_by_user_id: UUID
    request_id: str
    cash_close_difference: Decimal | None
    created_at: datetime


@dataclass(frozen=True, slots=True)
class ReconciliationAnomalyResolution:
    """Append-only record of a human investigation and resolution of an anomaly."""

    id: UUID
    business_id: UUID
    shift_id: UUID
    reconciliation_run_id: UUID
    anomaly_id: UUID
    resolved_by_user_id: UUID
    reason: str
    resolved_at: datetime
    created_at: datetime


@dataclass(frozen=True, slots=True)
class ReconciliationAnomaly:
    """One durable, explainable observation in a reconciliation run."""

    id: UUID
    business_id: UUID
    reconciliation_run_id: UUID
    shift_id: UUID
    type: ReconciliationAnomalyType
    status: ReconciliationAnomalyStatus
    sale_id: UUID | None
    payment_id: UUID | None
    related_payment_id: UUID | None
    expected_amount: Decimal | None
    observed_amount: Decimal | None
    currency: str | None
    details: dict[str, AnomalyDetailValue]
    created_at: datetime
    resolution: ReconciliationAnomalyResolution | None = None
