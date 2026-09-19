"""SQLAlchemy models for external POS connections and imported sales."""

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
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.branches.infrastructure.models import BranchRecord  # noqa: F401
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.identity_access.infrastructure.models import UserRecord  # noqa: F401
from recon_api.modules.registers.infrastructure.models import RegisterRecord  # noqa: F401


class ExternalSystemRecord(Base):
    """One configured POS/ERP source for a Business."""

    __tablename__ = "external_systems"
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_external_systems_status"),
        UniqueConstraint("business_id", "name", name="uq_external_systems_business_name"),
        UniqueConstraint("id", "business_id", name="uq_external_systems_id_business"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    system_type: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ExternalLocationMappingRecord(Base):
    """Maps a POS location/register reference to Qadra operational context."""

    __tablename__ = "external_location_mappings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["external_system_id", "business_id"],
            ["external_systems.id", "external_systems.business_id"],
            name="fk_external_location_system_business",
        ),
        ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_external_location_branch_business",
        ),
        ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_external_location_register_business",
        ),
        Index(
            "ix_external_location_mapping_lookup",
            "business_id",
            "external_system_id",
            "external_branch_ref",
            "external_register_ref",
            unique=True,
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_system_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_branch_ref: Mapped[str] = mapped_column(String(200), nullable=False)
    external_register_ref: Mapped[str] = mapped_column(String(200), nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    register_id: Mapped[UUID | None] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ExternalSaleRecord(Base):
    """Immutable commercial fact imported from a merchant-owned external POS."""

    __tablename__ = "external_sales"
    __table_args__ = (
        CheckConstraint("total_amount > 0", name="ck_external_sales_total_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_external_sales_currency"),
        ForeignKeyConstraint(
            ["external_system_id", "business_id"],
            ["external_systems.id", "external_systems.business_id"],
            name="fk_external_sales_system_business",
        ),
        ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_external_sales_branch_business",
        ),
        ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_external_sales_register_business",
        ),
        UniqueConstraint(
            "business_id",
            "external_system_id",
            "external_sale_id",
            name="uq_external_sales_business_system_external_id",
        ),
        UniqueConstraint("id", "business_id", name="uq_external_sales_id_business"),
        Index("ix_external_sales_business_occurred", "business_id", "occurred_at"),
        Index("ix_external_sales_business_branch", "business_id", "branch_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_system_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    register_id: Mapped[UUID | None] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=True)
    imported_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    external_sale_id: Mapped[str] = mapped_column(String(200), nullable=False)
    sale_number: Mapped[str | None] = mapped_column(String(200), nullable=True)
    external_branch_ref: Mapped[str] = mapped_column(String(200), nullable=False)
    external_register_ref: Mapped[str] = mapped_column(String(200), nullable=False)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    raw_payload: Mapped[dict[str, object]] = mapped_column(JSONB, nullable=False, default=dict)


class ExternalSaleItemRecord(Base):
    """A product/article line imported from an external POS sale."""

    __tablename__ = "external_sale_items"
    __table_args__ = (
        CheckConstraint("line_number > 0", name="ck_external_sale_items_line_positive"),
        CheckConstraint("quantity > 0", name="ck_external_sale_items_quantity_positive"),
        CheckConstraint(
            "unit_price IS NULL OR unit_price >= 0",
            name="ck_external_sale_items_unit_price_nonnegative",
        ),
        CheckConstraint("subtotal >= 0", name="ck_external_sale_items_subtotal_nonnegative"),
        ForeignKeyConstraint(
            ["external_sale_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_items_sale_business",
            ondelete="CASCADE",
        ),
        UniqueConstraint(
            "external_sale_id", "line_number", name="uq_external_sale_items_sale_line"
        ),
        Index("ix_external_sale_items_business_sale", "business_id", "external_sale_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_sale_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    line_number: Mapped[int] = mapped_column(nullable=False)
    external_product_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sku: Mapped[str | None] = mapped_column(String(200), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(18, 2), nullable=True)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
