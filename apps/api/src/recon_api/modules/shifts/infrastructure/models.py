"""SQLAlchemy persistence models owned by the shifts module."""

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
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.registers.infrastructure.models import RegisterRecord  # noqa: F401
from recon_api.modules.shifts.domain.entities import Shift
from recon_api.modules.shifts.domain.enums import ShiftStatus


class ShiftRecord(Base):
    """Persistent operational cash register shift session."""

    __tablename__ = "shifts"
    __table_args__ = (
        CheckConstraint("opening_cash >= 0", name="ck_shifts_opening_cash_non_negative"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_shifts_currency_iso_format"),
        CheckConstraint("status IN ('OPEN', 'CLOSED')", name="ck_shifts_status"),
        ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_shifts_register_business",
        ),
        UniqueConstraint("id", "business_id", name="uq_shifts_id_business_id"),
        Index(
            "uq_shifts_active_per_register",
            "register_id",
            unique=True,
            postgresql_where=text("status = 'OPEN'"),
        ),
        Index("ix_shifts_business_id", "business_id"),
        Index("ix_shifts_register_id", "register_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    register_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("registers.id"), nullable=False
    )
    opened_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    closed_by_user_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    opening_cash: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="OPEN", server_default="OPEN"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    def to_entity(self) -> Shift:
        return Shift(
            id=self.id,
            business_id=self.business_id,
            register_id=self.register_id,
            opened_by_user_id=self.opened_by_user_id,
            closed_by_user_id=self.closed_by_user_id,
            opened_at=self.opened_at,
            closed_at=self.closed_at,
            opening_cash=self.opening_cash,
            currency=self.currency,
            status=ShiftStatus(self.status),
            created_at=self.created_at,
            updated_at=self.updated_at,
        )

    @classmethod
    def from_entity(cls, shift: Shift) -> "ShiftRecord":
        return cls(
            id=shift.id,
            business_id=shift.business_id,
            register_id=shift.register_id,
            opened_by_user_id=shift.opened_by_user_id,
            closed_by_user_id=shift.closed_by_user_id,
            opened_at=shift.opened_at,
            closed_at=shift.closed_at,
            opening_cash=shift.opening_cash,
            currency=shift.currency,
            status=shift.status.value,
            created_at=shift.created_at,
            updated_at=shift.updated_at,
        )
