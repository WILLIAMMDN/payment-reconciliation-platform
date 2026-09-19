"""SQLAlchemy persistence for external POS integrations and imported sales."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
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
from recon_api.modules.payments.infrastructure.models import PaymentRecord  # noqa: F401
from recon_api.modules.registers.infrastructure.models import RegisterRecord  # noqa: F401


class PosIntegrationRecord(Base):
    """One configured external point-of-sale source for a business."""

    __tablename__ = "pos_integrations"
    __table_args__ = (
        CheckConstraint(
            "connection_mode IN ('API', 'CSV', 'MANUAL')",
            name="ck_pos_integrations_connection_mode",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'PAUSED')",
            name="ck_pos_integrations_status",
        ),
        UniqueConstraint("business_id", "name", name="uq_pos_integrations_business_name"),
        UniqueConstraint("id", "business_id", name="uq_pos_integrations_id_business"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    created_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    provider_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    connection_mode: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class PosLocationMappingRecord(Base):
    """Map one external branch/register pair to Qadra operational entities."""

    __tablename__ = "pos_location_mappings"
    __table_args__ = (
        UniqueConstraint(
            "business_id",
            "integration_id",
            "external_branch_key",
            "external_register_key",
            name="uq_pos_location_external_pair",
        ),
        UniqueConstraint("id", "business_id", name="uq_pos_location_mappings_id_business"),
        ForeignKeyConstraint(
            ["integration_id", "business_id"],
            ["pos_integrations.id", "pos_integrations.business_id"],
            name="fk_pos_location_mapping_integration_business",
        ),
        ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_pos_location_mapping_branch_business",
        ),
        ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_pos_location_mapping_register_business",
        ),
        Index(
            "ix_pos_location_mappings_business_integration",
            "business_id",
            "integration_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    integration_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    register_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_branch_key: Mapped[str] = mapped_column(String(200), nullable=False)
    external_register_key: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ExternalSaleRecord(Base):
    """Imported immutable sale from an external point-of-sale system."""

    __tablename__ = "external_sales"
    __table_args__ = (
        CheckConstraint("total_amount > 0", name="ck_external_sales_total_positive"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_external_sales_currency_iso_format"),
        CheckConstraint("payload_hash ~ '^[0-9a-f]{64}$'", name="ck_external_sales_payload_hash"),
        UniqueConstraint(
            "business_id",
            "integration_id",
            "external_sale_id",
            name="uq_external_sales_source_identifier",
        ),
        UniqueConstraint("id", "business_id", name="uq_external_sales_id_business"),
        ForeignKeyConstraint(
            ["integration_id", "business_id"],
            ["pos_integrations.id", "pos_integrations.business_id"],
            name="fk_external_sales_integration_business",
        ),
        ForeignKeyConstraint(
            ["mapping_id", "business_id"],
            ["pos_location_mappings.id", "pos_location_mappings.business_id"],
            name="fk_external_sales_mapping_business",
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
        Index(
            "ix_external_sales_business_occurred_at",
            "business_id",
            "occurred_at",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    integration_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    mapping_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    register_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    external_sale_id: Mapped[str] = mapped_column(String(200), nullable=False)
    receipt_number: Mapped[str | None] = mapped_column(String(200), nullable=True)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class ExternalSaleItemRecord(Base):
    """A product line imported with an external sale."""

    __tablename__ = "external_sale_items"
    __table_args__ = (
        CheckConstraint("line_number > 0", name="ck_external_sale_items_line_positive"),
        CheckConstraint("quantity > 0", name="ck_external_sale_items_quantity_positive"),
        CheckConstraint("unit_price >= 0", name="ck_external_sale_items_unit_price_nonnegative"),
        CheckConstraint("line_total >= 0", name="ck_external_sale_items_total_nonnegative"),
        UniqueConstraint(
            "external_sale_record_id",
            "line_number",
            name="uq_external_sale_items_sale_line",
        ),
        ForeignKeyConstraint(
            ["external_sale_record_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_items_sale_business",
            ondelete="CASCADE",
        ),
        Index(
            "ix_external_sale_items_business_sale",
            "business_id",
            "external_sale_record_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    external_sale_record_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=False
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    external_product_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    sku: Mapped[str | None] = mapped_column(String(200), nullable=True)
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    line_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ExternalSalePaymentMatchRecord(Base):
    """One explicit association between an imported sale and a digital payment."""

    __tablename__ = "external_sale_payment_matches"
    __table_args__ = (
        CheckConstraint(
            "source IN ('MANUAL', 'AUTO')",
            name="ck_external_sale_payment_matches_source",
        ),
        UniqueConstraint(
            "external_sale_record_id",
            name="uq_external_sale_payment_matches_sale",
        ),
        UniqueConstraint("payment_id", name="uq_external_sale_payment_matches_payment"),
        ForeignKeyConstraint(
            ["external_sale_record_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_payment_match_sale_business",
        ),
        ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_external_sale_payment_match_payment_business",
        ),
        Index(
            "ix_external_sale_payment_matches_business",
            "business_id",
            "matched_at",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    external_sale_record_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=False
    )
    payment_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    matched_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    matched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
