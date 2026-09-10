"""SQLAlchemy persistence for durable evidence extraction results."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord  # noqa: F401


class PaymentEvidenceExtractionRecord(Base):
    """The single logical OCR result for one immutable PaymentEvidence."""

    __tablename__ = "payment_evidence_extractions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PROCESSING', 'EXTRACTED', 'FAILED')",
            name="ck_payment_evidence_extractions_status",
        ),
        CheckConstraint(
            "attempts > 0",
            name="ck_payment_evidence_extractions_attempts_positive",
        ),
        CheckConstraint(
            "overall_confidence IS NULL OR (overall_confidence >= 0 AND overall_confidence <= 100)",
            name="ck_payment_evidence_extractions_confidence_range",
        ),
        CheckConstraint(
            "(status = 'PROCESSING' AND completed_at IS NULL AND error_code IS NULL) OR "
            "(status = 'EXTRACTED' AND completed_at IS NOT NULL AND error_code IS NULL "
            "AND overall_confidence IS NOT NULL) OR "
            "(status = 'FAILED' AND completed_at IS NOT NULL AND error_code IS NOT NULL)",
            name="ck_payment_evidence_extractions_completion_consistent",
        ),
        UniqueConstraint(
            "evidence_id",
            name="uq_payment_evidence_extractions_evidence_id",
        ),
        UniqueConstraint(
            "id",
            "evidence_id",
            "business_id",
            name="uq_payment_evidence_extractions_id_evidence_business",
        ),
        ForeignKeyConstraint(
            ["evidence_id", "business_id"],
            ["payment_evidence.id", "payment_evidence.business_id"],
            name="fk_payment_evidence_extractions_evidence_business",
        ),
        Index(
            "ix_payment_evidence_extractions_business_id_evidence_id",
            "business_id",
            "evidence_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    evidence_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    engine: Mapped[str] = mapped_column(String(64), nullable=False)
    engine_version: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    fields_json: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False, default=dict)
    overall_confidence: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
