"""SQLAlchemy persistence for immutable CashClose snapshots."""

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
from recon_api.modules.closing.domain.entities import CashClose
from recon_api.modules.closing.domain.enums import CashCloseStatus
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class CashCloseRecord(Base):
    """One immutable, tenant-consistent snapshot per Shift."""

    __tablename__ = "cash_closes"
    __table_args__ = (
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_cash_closes_currency_iso_format"),
        CheckConstraint("opening_cash >= 0", name="ck_cash_closes_opening_cash_non_negative"),
        CheckConstraint("cash_payments >= 0", name="ck_cash_closes_cash_payments_non_negative"),
        CheckConstraint("net_cash_in >= 0", name="ck_cash_closes_net_cash_in_non_negative"),
        CheckConstraint("net_payouts >= 0", name="ck_cash_closes_net_payouts_non_negative"),
        CheckConstraint("net_cash_drops >= 0", name="ck_cash_closes_net_cash_drops_non_negative"),
        CheckConstraint("cash_refunds = 0", name="ck_cash_closes_cash_refunds_zero"),
        CheckConstraint("observed_cash >= 0", name="ck_cash_closes_observed_cash_non_negative"),
        CheckConstraint(
            "expected_cash = opening_cash + cash_payments + net_cash_in "
            "- cash_refunds - net_payouts - net_cash_drops",
            name="ck_cash_closes_expected_formula",
        ),
        CheckConstraint(
            "difference_amount = observed_cash - expected_cash",
            name="ck_cash_closes_difference_formula",
        ),
        CheckConstraint(
            "(difference_amount = 0 AND status = 'BALANCED') OR "
            "(difference_amount <> 0 AND status = 'DIFFERENCE')",
            name="ck_cash_closes_status_matches_difference",
        ),
        UniqueConstraint("shift_id", name="uq_cash_closes_shift_id"),
        UniqueConstraint("id", "business_id", name="uq_cash_closes_id_business_id"),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_cash_closes_shift_business",
        ),
        Index("ix_cash_closes_business_id_shift_id", "business_id", "shift_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    opening_cash: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    cash_payments: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    net_cash_in: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    net_payouts: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    net_cash_drops: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    cash_refunds: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    expected_cash: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    observed_cash: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    difference_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    closed_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    closed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> CashClose:
        return CashClose(
            id=self.id,
            business_id=self.business_id,
            shift_id=self.shift_id,
            currency=self.currency,
            opening_cash=self.opening_cash,
            cash_payments=self.cash_payments,
            net_cash_in=self.net_cash_in,
            net_payouts=self.net_payouts,
            net_cash_drops=self.net_cash_drops,
            cash_refunds=self.cash_refunds,
            expected_cash=self.expected_cash,
            observed_cash=self.observed_cash,
            difference_amount=self.difference_amount,
            status=CashCloseStatus(self.status),
            closed_by_user_id=self.closed_by_user_id,
            closed_at=self.closed_at,
            created_at=self.created_at,
        )

    @classmethod
    def from_entity(cls, close: CashClose) -> "CashCloseRecord":
        return cls(
            id=close.id,
            business_id=close.business_id,
            shift_id=close.shift_id,
            currency=close.currency,
            opening_cash=close.opening_cash,
            cash_payments=close.cash_payments,
            net_cash_in=close.net_cash_in,
            net_payouts=close.net_payouts,
            net_cash_drops=close.net_cash_drops,
            cash_refunds=close.cash_refunds,
            expected_cash=close.expected_cash,
            observed_cash=close.observed_cash,
            difference_amount=close.difference_amount,
            status=close.status.value,
            closed_by_user_id=close.closed_by_user_id,
            closed_at=close.closed_at,
            created_at=close.created_at,
        )
