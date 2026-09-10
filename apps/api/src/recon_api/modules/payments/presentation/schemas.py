"""Strict HTTP schemas for Payment and Evidence commands."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.payments.domain.duplicates import (
    DuplicateCandidateStatus,
    DuplicateSignal,
)
from recon_api.modules.payments.domain.enums import (
    CaptureSource,
    DuplicateStatus,
    EvidenceStatus,
    EvidenceType,
    PaymentMethod,
    PaymentVerificationStatus,
)


class PaymentCreate(BaseModel):
    """One full payment tender for one Sale; Shift is server-derived."""

    model_config = ConfigDict(extra="forbid")

    sale_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney
    currency: CurrencyCode


# Backward compatibility alias
CashPaymentCreate = PaymentCreate


class PaymentAllocationRead(BaseModel):
    """The one immutable full allocation returned with a Payment."""

    model_config = ConfigDict(frozen=True)

    payment_id: UUID
    sale_id: UUID
    allocated_amount: ExactNonNegativeMoney
    currency: CurrencyCode


class PaymentRead(BaseModel):
    """Public Payment with its atomically persisted allocation."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    created_by_user_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney
    currency: CurrencyCode
    verification_status: Literal[PaymentVerificationStatus.RECORDED]
    duplicate_status: DuplicateStatus = DuplicateStatus.NONE
    occurred_at: datetime
    created_at: datetime
    allocation: PaymentAllocationRead


# Backward compatibility alias
CashPaymentRead = PaymentRead


class EvidenceUploadIntentRequest(BaseModel):
    """Payload to request a presigned upload URL for payment evidence."""

    model_config = ConfigDict(extra="forbid")

    mime_type: str
    size_bytes: int
    capture_source: CaptureSource


class EvidenceUploadIntentResponse(BaseModel):
    """Presigned upload target returned to client."""

    model_config = ConfigDict(frozen=True)

    storage_key: str
    upload_url: str
    upload_fields: dict[str, str] = Field(default_factory=dict)
    expires_at: datetime
    required_headers: dict[str, str] = Field(default_factory=dict)


class EvidenceFinalizeRequest(BaseModel):
    """Payload to finalize and verify uploaded evidence object."""

    model_config = ConfigDict(extra="forbid")

    storage_key: str
    sha256: str
    mime_type: str
    size_bytes: int
    evidence_type: Literal[EvidenceType.PAYMENT_RECEIPT]
    capture_source: CaptureSource
    captured_at: datetime


class PaymentEvidenceRead(BaseModel):
    """Public PaymentEvidence representation."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    payment_id: UUID
    storage_key: str
    sha256: str
    mime_type: str
    size_bytes: int
    evidence_type: Literal[EvidenceType.PAYMENT_RECEIPT]
    capture_source: CaptureSource
    status: EvidenceStatus
    captured_at: datetime
    created_at: datetime


class PaymentDuplicateCandidateRead(BaseModel):
    """Minimal explanation for one durable Payment duplicate candidate."""

    model_config = ConfigDict(frozen=True)

    candidate_id: UUID
    related_payment_id: UUID
    signals: list[DuplicateSignal]
    detected_at: datetime
    status: DuplicateCandidateStatus
