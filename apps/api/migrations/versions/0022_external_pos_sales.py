"""Add external POS connections, imported sales, items, and payment linkage.

Revision ID: 0022_external_pos_sales
Revises: 0021_production_index_hardening
Create Date: 2026-09-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022_external_pos_sales"
down_revision: str | Sequence[str] | None = "0021_production_index_hardening"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "external_systems",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("system_type", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_external_systems_status"),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name="fk_external_systems_business"
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"], name="fk_external_systems_created_by"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_systems"),
        sa.UniqueConstraint("business_id", "name", name="uq_external_systems_business_name"),
        sa.UniqueConstraint("id", "business_id", name="uq_external_systems_id_business"),
    )
    op.create_index("ix_external_systems_business", "external_systems", ["business_id"])

    op.create_table(
        "external_location_mappings",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_system_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_branch_ref", sa.String(200), nullable=False),
        sa.Column("external_register_ref", sa.String(200), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["external_system_id", "business_id"],
            ["external_systems.id", "external_systems.business_id"],
            name="fk_external_location_system_business",
        ),
        sa.ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_external_location_branch_business",
        ),
        sa.ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_external_location_register_business",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_location_mappings"),
    )
    op.create_index(
        "ix_external_location_mapping_lookup",
        "external_location_mappings",
        ["business_id", "external_system_id", "external_branch_ref", "external_register_ref"],
        unique=True,
    )

    op.create_table(
        "external_sales",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_system_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("imported_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_sale_id", sa.String(200), nullable=False),
        sa.Column("sale_number", sa.String(200), nullable=True),
        sa.Column("external_branch_ref", sa.String(200), nullable=False),
        sa.Column("external_register_ref", sa.String(200), nullable=False),
        sa.Column("total_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("raw_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.CheckConstraint("total_amount > 0", name="ck_external_sales_total_positive"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_external_sales_currency"),
        sa.ForeignKeyConstraint(
            ["external_system_id", "business_id"],
            ["external_systems.id", "external_systems.business_id"],
            name="fk_external_sales_system_business",
        ),
        sa.ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_external_sales_branch_business",
        ),
        sa.ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_external_sales_register_business",
        ),
        sa.ForeignKeyConstraint(
            ["imported_by_user_id"], ["users.id"], name="fk_external_sales_imported_by"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_sales"),
        sa.UniqueConstraint(
            "business_id",
            "external_system_id",
            "external_sale_id",
            name="uq_external_sales_business_system_external_id",
        ),
        sa.UniqueConstraint("id", "business_id", name="uq_external_sales_id_business"),
    )
    op.create_index(
        "ix_external_sales_business_occurred", "external_sales", ["business_id", "occurred_at"]
    )
    op.create_index(
        "ix_external_sales_business_branch", "external_sales", ["business_id", "branch_id"]
    )

    op.create_table(
        "external_sale_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_sale_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("line_number", sa.Integer(), nullable=False),
        sa.Column("external_product_id", sa.String(200), nullable=True),
        sa.Column("sku", sa.String(200), nullable=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Numeric(18, 3), nullable=False),
        sa.Column("unit_price", sa.Numeric(18, 2), nullable=True),
        sa.Column("subtotal", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.CheckConstraint("line_number > 0", name="ck_external_sale_items_line_positive"),
        sa.CheckConstraint("quantity > 0", name="ck_external_sale_items_quantity_positive"),
        sa.CheckConstraint(
            "unit_price IS NULL OR unit_price >= 0",
            name="ck_external_sale_items_unit_price_nonnegative",
        ),
        sa.CheckConstraint("subtotal >= 0", name="ck_external_sale_items_subtotal_nonnegative"),
        sa.ForeignKeyConstraint(
            ["external_sale_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_items_sale_business",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_sale_items"),
        sa.UniqueConstraint(
            "external_sale_id", "line_number", name="uq_external_sale_items_sale_line"
        ),
    )
    op.create_index(
        "ix_external_sale_items_business_sale",
        "external_sale_items",
        ["business_id", "external_sale_id"],
    )

    op.add_column(
        "payments", sa.Column("external_sale_id", postgresql.UUID(as_uuid=True), nullable=True)
    )
    op.create_foreign_key(
        "fk_payments_external_sale_business",
        "payments",
        "external_sales",
        ["external_sale_id", "business_id"],
        ["id", "business_id"],
    )
    op.create_index(
        "ix_payments_business_external_sale", "payments", ["business_id", "external_sale_id"]
    )
    op.drop_constraint("ck_payments_source_context", "payments", type_="check")
    op.create_check_constraint(
        "ck_payments_source_context",
        "payments",
        "(source = 'QADRA_SALE' AND shift_id IS NOT NULL "
        "AND client_capture_id IS NULL AND external_sale_id IS NULL) OR "
        "(source = 'QUICK_CAPTURE' AND shift_id IS NULL "
        "AND method <> 'CASH' AND client_capture_id IS NOT NULL "
        "AND external_sale_id IS NULL) OR "
        "(source = 'EXTERNAL_SYSTEM' AND shift_id IS NULL AND method <> 'CASH' "
        "AND client_capture_id IS NOT NULL AND external_sale_id IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_payments_source_context", "payments", type_="check")
    op.create_check_constraint(
        "ck_payments_source_context",
        "payments",
        "(source = 'QADRA_SALE' AND shift_id IS NOT NULL AND client_capture_id IS NULL) OR "
        "(source = 'QUICK_CAPTURE' AND shift_id IS NULL AND method <> 'CASH' "
        "AND client_capture_id IS NOT NULL) OR "
        "(source = 'EXTERNAL_SYSTEM' AND method <> 'CASH')",
    )
    op.drop_index("ix_payments_business_external_sale", table_name="payments")
    op.drop_constraint("fk_payments_external_sale_business", "payments", type_="foreignkey")
    op.drop_column("payments", "external_sale_id")
    op.drop_index("ix_external_sale_items_business_sale", table_name="external_sale_items")
    op.drop_table("external_sale_items")
    op.drop_index("ix_external_sales_business_branch", table_name="external_sales")
    op.drop_index("ix_external_sales_business_occurred", table_name="external_sales")
    op.drop_table("external_sales")
    op.drop_index("ix_external_location_mapping_lookup", table_name="external_location_mappings")
    op.drop_table("external_location_mappings")
    op.drop_index("ix_external_systems_business", table_name="external_systems")
    op.drop_table("external_systems")
