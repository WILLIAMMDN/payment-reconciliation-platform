"""Append-only persistence model for human evidence reviews."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import MembershipRecord  # noqa: F401
from recon_api.modules.extraction.infrastructure.models import (  # noqa: F401
    PaymentEvidenceExtractionRecord,
)
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord  # noqa: F401


class PaymentEvidenceReviewRecord(Base):
    """One immutable human-authored revision and its effective-field snapshot."""

    __tablename__ = "payment_evidence_reviews"
    __table_args__ = (
        CheckConstraint("revision > 0", name="ck_payment_evidence_reviews_revision_positive"),
        UniqueConstraint(
            "evidence_id", "revision", name="uq_payment_evidence_reviews_evidence_revision"
        ),
        ForeignKeyConstraint(
            ["evidence_id", "business_id"],
            ["payment_evidence.id", "payment_evidence.business_id"],
            name="fk_payment_evidence_reviews_evidence_business",
        ),
        ForeignKeyConstraint(
            ["extraction_id", "evidence_id", "business_id"],
            [
                "payment_evidence_extractions.id",
                "payment_evidence_extractions.evidence_id",
                "payment_evidence_extractions.business_id",
            ],
            name="fk_payment_evidence_reviews_extraction_evidence_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "reviewed_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name="fk_payment_evidence_reviews_reviewer_membership",
        ),
        Index(
            "ix_payment_evidence_reviews_business_evidence_revision",
            "business_id",
            "evidence_id",
            "revision",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    evidence_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    extraction_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    reviewed_by_user_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    corrections_json: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    effective_fields_json: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
