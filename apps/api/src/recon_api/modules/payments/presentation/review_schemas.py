"""Strict HTTP schemas for human evidence review and secure viewing."""

import unicodedata
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
)

from recon_api.modules.payments.domain.reviews import ReviewFieldSource

ExactReviewAmount = Annotated[str, StringConstraints(pattern=r"^[0-9]+\.[0-9]{2}$")]
ReviewPaymentMethod = Literal["YAPE", "PLIN", "BANK_TRANSFER"]


def _clean_human_text(value: str, *, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} must not be blank")
    if "<" in cleaned or ">" in cleaned:
        raise ValueError(f"{field_name} must not contain HTML markup")
    if any(unicodedata.category(character).startswith("C") for character in cleaned):
        raise ValueError(f"{field_name} contains unsupported control characters")
    return cleaned


class EvidenceReviewCorrections(BaseModel):
    """Partial whitelist of values a reviewer may accept, replace, or explicitly clear."""

    model_config = ConfigDict(extra="forbid")

    payment_method: ReviewPaymentMethod | None = None
    amount: ExactReviewAmount | None = None
    currency: Literal["PEN"] | None = None
    operation_code: str | None = Field(default=None, max_length=128)
    recipient: str | None = Field(default=None, max_length=200)
    occurred_at: datetime | None = None

    @field_validator("operation_code", "recipient")
    @classmethod
    def clean_bounded_text(cls, value: str | None, info: ValidationInfo) -> str | None:
        if value is None:
            return None
        return _clean_human_text(value, field_name=info.field_name or "value")


class EvidenceReviewCreate(BaseModel):
    """One append-only review command."""

    model_config = ConfigDict(extra="forbid")

    corrections: EvidenceReviewCorrections
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str) -> str:
        return _clean_human_text(value, field_name="reason")


class EffectiveEvidenceFieldRead(BaseModel):
    """Effective value with explicit provenance and unmodified OCR confidence."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    value: str | None
    source: ReviewFieldSource
    ocr_confidence: int | None = Field(default=None, ge=0, le=100)


class EffectiveEvidenceFieldsRead(BaseModel):
    """Complete snapshot of reviewable evidence fields."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    payment_method: EffectiveEvidenceFieldRead
    amount: EffectiveEvidenceFieldRead
    currency: EffectiveEvidenceFieldRead
    operation_code: EffectiveEvidenceFieldRead
    recipient: EffectiveEvidenceFieldRead
    occurred_at: EffectiveEvidenceFieldRead


class EvidenceReviewRead(BaseModel):
    """Public immutable human review revision."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    review_id: UUID
    evidence_id: UUID
    extraction_id: UUID
    revision: int = Field(gt=0)
    corrections: EvidenceReviewCorrections
    effective_fields: EffectiveEvidenceFieldsRead
    reason: str
    reviewed_by_user_id: UUID
    created_at: datetime


class EvidenceViewIntentResponse(BaseModel):
    """Short-lived GET capability for one private final evidence object."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    read_url: str
    expires_at: datetime
