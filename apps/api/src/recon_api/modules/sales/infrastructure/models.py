"""SQLAlchemy persistence for immutable Sale facts."""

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
from recon_api.modules.branches.infrastructure.models import BranchRecord  # noqa: F401
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.registers.infrastructure.models import RegisterRecord  # noqa: F401
from recon_api.modules.sales.domain.entities import Sale
from recon_api.modules.sales.domain.enums import SaleStatus
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class SaleRecord(Base):
    """Persistent Sale with tenant-consistent operational references."""

    __tablename__ = "sales"
    __table_args__ = (
        CheckConstraint("char_length(btrim(sale_number)) > 0", name="ck_sales_number_not_blank"),
        CheckConstraint("total_amount > 0", name="ck_sales_total_amount_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_sales_currency_iso_format"),
        CheckConstraint("status = 'RECORDED'", name="ck_sales_status"),
        UniqueConstraint("business_id", "sale_number", name="uq_sales_business_id_sale_number"),
        UniqueConstraint("id", "business_id", name="uq_sales_id_business_id"),
        ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_sales_branch_business",
        ),
        ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_sales_register_business",
        ),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_sales_shift_business",
        ),
        Index("ix_sales_business_id_shift_id", "business_id", "shift_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    branch_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    register_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    sale_number: Mapped[str] = mapped_column(String, nullable=False)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="RECORDED")
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> Sale:
        return Sale(
            id=self.id,
            business_id=self.business_id,
            branch_id=self.branch_id,
            register_id=self.register_id,
            shift_id=self.shift_id,
            created_by_user_id=self.created_by_user_id,
            sale_number=self.sale_number,
            total_amount=self.total_amount,
            currency=self.currency,
            status=SaleStatus(self.status),
            occurred_at=self.occurred_at,
            created_at=self.created_at,
        )

    @classmethod
    def from_entity(cls, sale: Sale) -> "SaleRecord":
        return cls(
            id=sale.id,
            business_id=sale.business_id,
            branch_id=sale.branch_id,
            register_id=sale.register_id,
            shift_id=sale.shift_id,
            created_by_user_id=sale.created_by_user_id,
            sale_number=sale.sale_number,
            total_amount=sale.total_amount,
            currency=sale.currency,
            status=sale.status.value,
            occurred_at=sale.occurred_at,
            created_at=sale.created_at,
        )
