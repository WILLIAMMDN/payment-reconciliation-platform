"""Framework-independent Payment, allocation, and evidence facts."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.payments.domain.enums import (
    CaptureSource,
    DuplicateStatus,
    EvidenceStatus,
    EvidenceType,
    PaymentMethod,
    PaymentSource,
    PaymentVerificationStatus,
)


@dataclass(frozen=True, slots=True)
class PaymentAllocation:
    """The full immutable allocation of one Payment."""

    payment_id: UUID
    sale_id: UUID
    allocated_amount: Decimal
    currency: str


@dataclass(frozen=True, slots=True)
class Payment:
    """A recorded payment tender."""

    id: UUID
    business_id: UUID
    shift_id: UUID | None
    created_by_user_id: UUID
    method: PaymentMethod
    amount: Decimal
    currency: str
    verification_status: PaymentVerificationStatus
    occurred_at: datetime
    created_at: datetime
    duplicate_status: DuplicateStatus = DuplicateStatus.NONE
    source: PaymentSource = PaymentSource.QADRA_SALE
    client_capture_id: UUID | None = None
    external_sale_id: UUID | None = None


@dataclass(frozen=True, slots=True)
class PaymentEvidence:
    """An uploaded evidence artifact backing a digital payment."""

    id: UUID
    business_id: UUID
    payment_id: UUID
    storage_key: str
    sha256: str
    mime_type: str
    size_bytes: int
    evidence_type: EvidenceType
    capture_source: CaptureSource
    status: EvidenceStatus
    captured_at: datetime
    created_at: datetime
