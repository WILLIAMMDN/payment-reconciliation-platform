"""SQLAlchemy persistence for Payment declarations, allocations, and evidence."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.external_sales.infrastructure.models import ExternalSaleRecord  # noqa: F401
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation, PaymentEvidence
from recon_api.modules.payments.domain.enums import (
    CaptureSource,
    DuplicateStatus,
    EvidenceStatus,
    EvidenceType,
    PaymentMethod,
    PaymentSource,
    PaymentVerificationStatus,
)
from recon_api.modules.sales.infrastructure.models import SaleRecord  # noqa: F401
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class PaymentRecord(Base):
    """Persistent tender; Shift is required only for the QADRA_SALE source."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint(
            "method IN ('CASH', 'YAPE', 'PLIN', 'BANK_TRANSFER')",
            name="ck_payments_method",
        ),
        CheckConstraint("amount > 0", name="ck_payments_amount_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_payments_currency_iso_format"),
        CheckConstraint("verification_status = 'RECORDED'", name="ck_payments_status"),
        CheckConstraint(
            "duplicate_status IN ("
            "'NONE', 'POSSIBLE_DUPLICATE', 'CONFIRMED_DUPLICATE', 'RESOLVED_NOT_DUPLICATE'"
            ")",
            name="ck_payments_duplicate_status",
        ),
        CheckConstraint(
            "source IN ('QADRA_SALE', 'QUICK_CAPTURE', 'EXTERNAL_SYSTEM')",
            name="ck_payments_source",
        ),
        CheckConstraint(
            "(source = 'QADRA_SALE' AND shift_id IS NOT NULL "
            "AND client_capture_id IS NULL AND external_sale_id IS NULL) OR "
            "(source = 'QUICK_CAPTURE' AND shift_id IS NULL "
            "AND method <> 'CASH' AND client_capture_id IS NOT NULL "
            "AND external_sale_id IS NULL) OR "
            "(source = 'EXTERNAL_SYSTEM' AND shift_id IS NULL AND method <> 'CASH' "
            "AND client_capture_id IS NOT NULL AND external_sale_id IS NOT NULL)",
            name="ck_payments_source_context",
        ),
        UniqueConstraint("id", "business_id", name="uq_payments_id_business_id"),
        UniqueConstraint(
            "business_id", "client_capture_id", name="uq_payments_business_client_capture"
        ),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_payments_shift_business",
        ),
        ForeignKeyConstraint(
            ["external_sale_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_payments_external_sale_business",
        ),
        Index("ix_payments_business_id_shift_id", "business_id", "shift_id"),
        Index(
            "ix_payments_business_occurred_method",
            "business_id",
            "occurred_at",
            "method",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID | None] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    method: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    verification_status: Mapped[str] = mapped_column(String(24), nullable=False)
    duplicate_status: Mapped[str] = mapped_column(String(32), default="NONE", nullable=False)
    source: Mapped[str] = mapped_column(
        String(24), default="QADRA_SALE", server_default="QADRA_SALE", nullable=False
    )
    client_capture_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=True
    )
    external_sale_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=True
    )
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> Payment:
        return Payment(
            id=self.id,
            business_id=self.business_id,
            shift_id=self.shift_id,
            created_by_user_id=self.created_by_user_id,
            method=PaymentMethod(self.method),
            amount=self.amount,
            currency=self.currency,
            verification_status=PaymentVerificationStatus(self.verification_status),
            occurred_at=self.occurred_at,
            created_at=self.created_at,
            duplicate_status=DuplicateStatus(self.duplicate_status),
            source=PaymentSource(self.source),
            client_capture_id=self.client_capture_id,
            external_sale_id=self.external_sale_id,
        )


class PaymentEvidenceRecord(Base):
    """Uploaded payment evidence artifacts backing digital payments."""

    __tablename__ = "payment_evidence"
    __table_args__ = (
        CheckConstraint(
            "mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_payment_evidence_mime_type",
        ),
        CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name="ck_payment_evidence_size_bytes",
        ),
        CheckConstraint(
            "evidence_type = 'PAYMENT_RECEIPT'",
            name="ck_payment_evidence_type",
        ),
        CheckConstraint(
            "capture_source IN ('CAMERA', 'FILE')",
            name="ck_payment_evidence_capture_source",
        ),
        CheckConstraint(
            "status IN ('UPLOADED', 'PROCESSING', 'EXTRACTED', 'FAILED', 'REVIEWED')",
            name="ck_payment_evidence_status",
        ),
        CheckConstraint(
            "sha256 ~ '^[0-9a-f]{64}$'",
            name="ck_payment_evidence_sha256",
        ),
        UniqueConstraint("id", "business_id", name="uq_payment_evidence_id_business_id"),
        UniqueConstraint(
            "business_id", "storage_key", name="uq_payment_evidence_business_id_storage_key"
        ),
        ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_payment_evidence_payment_business",
        ),
        Index("ix_payment_evidence_business_id_payment_id", "business_id", "payment_id"),
        Index("ix_payment_evidence_business_id_sha256", "business_id", "sha256"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    payment_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    evidence_type: Mapped[str] = mapped_column(String(32), nullable=False)
    capture_source: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> PaymentEvidence:
        return PaymentEvidence(
            id=self.id,
            business_id=self.business_id,
            payment_id=self.payment_id,
            storage_key=self.storage_key,
            sha256=self.sha256,
            mime_type=self.mime_type,
            size_bytes=int(self.size_bytes),
            evidence_type=EvidenceType(self.evidence_type),
            capture_source=CaptureSource(self.capture_source),
            status=EvidenceStatus(self.status),
            captured_at=self.captured_at,
            created_at=self.created_at,
        )


class PaymentAllocationRecord(Base):
    """Exactly one full allocation per FIN-001 Payment and Sale."""

    __tablename__ = "payment_allocations"
    __table_args__ = (
        CheckConstraint("allocated_amount > 0", name="ck_payment_allocations_amount_positive"),
        CheckConstraint(
            "currency ~ '^[A-Z]{3}$'", name="ck_payment_allocations_currency_iso_format"
        ),
        UniqueConstraint(
            "business_id", "sale_id", name="uq_payment_allocations_business_id_sale_id"
        ),
        ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_payment_allocations_payment_business",
        ),
        ForeignKeyConstraint(
            ["sale_id", "business_id"],
            ["sales.id", "sales.business_id"],
            name="fk_payment_allocations_sale_business",
        ),
        Index("ix_payment_allocations_business_id", "business_id"),
    )

    payment_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    sale_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    allocated_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)

    def to_entity(self) -> PaymentAllocation:
        return PaymentAllocation(
            payment_id=self.payment_id,
            sale_id=self.sale_id,
            allocated_amount=self.allocated_amount,
            currency=self.currency,
        )
