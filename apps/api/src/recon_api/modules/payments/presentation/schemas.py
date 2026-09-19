"""Strict HTTP schemas for Payment and Evidence commands."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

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
    PaymentEvidenceSummaryStatus,
    PaymentMethod,
    PaymentSource,
    PaymentVerificationStatus,
)


class PaymentCreate(BaseModel):
    """One full payment tender for one Sale; Shift is server-derived."""

    model_config = ConfigDict(extra="forbid")

    sale_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney
    currency: CurrencyCode


class QuickCapturePaymentCreate(BaseModel):
    """One standalone digital declaration correlated to a durable client queue item."""

    model_config = ConfigDict(extra="forbid")

    client_capture_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney = Field(gt=0)
    currency: CurrencyCode
    occurred_at: AwareDatetime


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
    shift_id: UUID | None
    created_by_user_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney
    currency: CurrencyCode
    verification_status: Literal[PaymentVerificationStatus.RECORDED]
    duplicate_status: DuplicateStatus = DuplicateStatus.NONE
    source: PaymentSource = PaymentSource.QADRA_SALE
    client_capture_id: UUID | None = None
    external_sale_id: UUID | None = None
    occurred_at: datetime
    created_at: datetime
    allocation: PaymentAllocationRead | None
    evidence_status: PaymentEvidenceSummaryStatus = PaymentEvidenceSummaryStatus.PENDING_UPLOAD
    evidence_count: int = Field(default=0, ge=0)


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


class DigitalMethodSummaryRead(BaseModel):
    """Count and exact total for one digital provider/method."""

    model_config = ConfigDict(frozen=True)

    method: PaymentMethod
    count: int = Field(ge=0)
    total_amount: ExactNonNegativeMoney


class DigitalDaySummaryRead(BaseModel):
    """One calendar day in the Business timezone."""

    model_config = ConfigDict(frozen=True)

    day: date
    count: int = Field(ge=0)
    total_amount: ExactNonNegativeMoney
    by_method: list[DigitalMethodSummaryRead]


class DigitalExceptionSummaryRead(BaseModel):
    """Payment-level exception counts; each Payment is counted at most once per field."""

    model_config = ConfigDict(frozen=True)

    pending_evidence: int = Field(ge=0)
    processing_evidence: int = Field(ge=0)
    needs_review: int = Field(ge=0)
    possible_duplicates: int = Field(ge=0)


class DigitalPaymentSummaryRead(BaseModel):
    """Period reconciliation projection for valid digital declarations."""

    model_config = ConfigDict(frozen=True)

    period_start: AwareDatetime
    period_end: AwareDatetime
    currency: CurrencyCode
    count: int = Field(ge=0)
    total_amount: ExactNonNegativeMoney
    by_method: list[DigitalMethodSummaryRead]
    by_day: list[DigitalDaySummaryRead]
    exceptions: DigitalExceptionSummaryRead
