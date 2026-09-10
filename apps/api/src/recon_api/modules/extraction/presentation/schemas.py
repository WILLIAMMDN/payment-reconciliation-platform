"""Public normalized extraction response schemas."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from recon_api.modules.extraction.domain.models import ExtractionStatus


class DetectedFieldRead(BaseModel):
    """One normalized detected value and its OCR-derived confidence."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    value: str
    confidence: int = Field(ge=0, le=100)


class NormalizedFieldsRead(BaseModel):
    """MVP fields; absent observations are explicit nulls."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    payment_method: DetectedFieldRead | None = None
    amount: DetectedFieldRead | None = None
    currency: DetectedFieldRead | None = None
    operation_code: DetectedFieldRead | None = None
    recipient: DetectedFieldRead | None = None
    occurred_at: DetectedFieldRead | None = None


class EvidenceExtractionRead(BaseModel):
    """Public extraction state; raw OCR and storage credentials remain private."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    evidence_id: UUID
    status: ExtractionStatus
    engine: Literal["tesseract"]
    engine_version: str
    fields: NormalizedFieldsRead
    overall_confidence: int | None = Field(default=None, ge=0, le=100)
    error_code: str | None
    created_at: datetime
    completed_at: datetime | None
