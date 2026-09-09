"""SQLAlchemy persistence for immutable CashMovement facts."""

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
from recon_api.modules.cash_movements.domain.entities import CashMovement
from recon_api.modules.cash_movements.domain.enums import CashMovementType
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class CashMovementRecord(Base):
    """Persistent drawer fact with a tenant- and Shift-safe reversal link."""

    __tablename__ = "cash_movements"
    __table_args__ = (
        CheckConstraint(
            "type IN ('CASH_IN', 'PAYOUT', 'CASH_DROP', 'REVERSAL')",
            name="ck_cash_movements_type",
        ),
        CheckConstraint("amount > 0", name="ck_cash_movements_amount_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_cash_movements_currency_iso_format"),
        CheckConstraint(
            "char_length(btrim(reason)) > 0", name="ck_cash_movements_reason_not_blank"
        ),
        CheckConstraint(
            "(type = 'REVERSAL' AND reverses_cash_movement_id IS NOT NULL) OR "
            "(type <> 'REVERSAL' AND reverses_cash_movement_id IS NULL)",
            name="ck_cash_movements_reversal_target",
        ),
        UniqueConstraint("reverses_cash_movement_id", name="uq_cash_movements_reverses_movement"),
        UniqueConstraint(
            "id", "shift_id", "business_id", name="uq_cash_movements_id_shift_business"
        ),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_cash_movements_shift_business",
        ),
        ForeignKeyConstraint(
            ["reverses_cash_movement_id", "shift_id", "business_id"],
            ["cash_movements.id", "cash_movements.shift_id", "cash_movements.business_id"],
            name="fk_cash_movements_reversal_target",
        ),
        Index("ix_cash_movements_business_id_shift_id", "business_id", "shift_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    reason: Mapped[str] = mapped_column(String, nullable=False)
    reverses_cash_movement_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=True
    )
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> CashMovement:
        return CashMovement(
            id=self.id,
            business_id=self.business_id,
            shift_id=self.shift_id,
            type=CashMovementType(self.type),
            amount=self.amount,
            currency=self.currency,
            reason=self.reason,
            reverses_cash_movement_id=self.reverses_cash_movement_id,
            created_by_user_id=self.created_by_user_id,
            occurred_at=self.occurred_at,
            created_at=self.created_at,
        )

    @classmethod
    def from_entity(cls, movement: CashMovement) -> "CashMovementRecord":
        return cls(
            id=movement.id,
            business_id=movement.business_id,
            shift_id=movement.shift_id,
            type=movement.type.value,
            amount=movement.amount,
            currency=movement.currency,
            reason=movement.reason,
            reverses_cash_movement_id=movement.reverses_cash_movement_id,
            created_by_user_id=movement.created_by_user_id,
            occurred_at=movement.occurred_at,
            created_at=movement.created_at,
        )
