"""SQLAlchemy persistence for cash Payments and full allocations."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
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
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation
from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentVerificationStatus
from recon_api.modules.sales.infrastructure.models import SaleRecord  # noqa: F401
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class PaymentRecord(Base):
    """Persistent cash tender with immutable currency and Shift snapshots."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("method = 'CASH'", name="ck_payments_method"),
        CheckConstraint("amount > 0", name="ck_payments_amount_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_payments_currency_iso_format"),
        CheckConstraint("verification_status = 'RECORDED'", name="ck_payments_status"),
        UniqueConstraint("id", "business_id", name="uq_payments_id_business_id"),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_payments_shift_business",
        ),
        Index("ix_payments_business_id_shift_id", "business_id", "shift_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    method: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    verification_status: Mapped[str] = mapped_column(String(24), nullable=False)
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
