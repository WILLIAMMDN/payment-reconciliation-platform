"""Persistence model for durable, explainable duplicate candidate pairs."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.payments.infrastructure.models import PaymentRecord  # noqa: F401


class PaymentDuplicateCandidateRecord(Base):
    """One stable unordered Payment pair with current automatic-rule evidence."""

    __tablename__ = "payment_duplicate_candidates"
    __table_args__ = (
        CheckConstraint(
            "payment_a_id < payment_b_id",
            name="ck_payment_duplicate_candidates_ordered_pair",
        ),
        CheckConstraint(
            "detected_by = 'AUTOMATIC_BASIC_V1'",
            name="ck_payment_duplicate_candidates_detected_by",
        ),
        CheckConstraint(
            "jsonb_typeof(signals_json) = 'array' AND jsonb_array_length(signals_json) > 0",
            name="ck_payment_duplicate_candidates_signals",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'SUPERSEDED')",
            name="ck_payment_duplicate_candidates_status",
        ),
        ForeignKeyConstraint(
            ["payment_a_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_payment_duplicate_candidates_payment_a_business",
        ),
        ForeignKeyConstraint(
            ["payment_b_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_payment_duplicate_candidates_payment_b_business",
        ),
        Index(
            "ix_payment_duplicate_candidates_business_payment_a_status",
            "business_id",
            "payment_a_id",
            "status",
        ),
        Index(
            "ix_payment_duplicate_candidates_business_payment_b_status",
            "business_id",
            "payment_b_id",
            "status",
        ),
        UniqueConstraint(
            "business_id",
            "payment_a_id",
            "payment_b_id",
            name="uq_payment_duplicate_candidates_business_pair",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    payment_a_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    payment_b_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    detected_by: Mapped[str] = mapped_column(String(32), nullable=False)
    signals_json: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
