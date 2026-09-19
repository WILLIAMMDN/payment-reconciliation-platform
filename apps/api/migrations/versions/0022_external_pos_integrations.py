"""Add external POS integrations, imported sales, items, and payment matches.

Revision ID: 0022_external_pos_integrations
Revises: 0021_production_index_hardening
Create Date: 2026-09-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022_external_pos_integrations"
down_revision: str | Sequence[str] | None = "0021_production_index_hardening"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pos_integrations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("provider_name", sa.String(200), nullable=True),
        sa.Column("connection_mode", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "connection_mode IN ('API', 'CSV', 'MANUAL')",
            name="ck_pos_integrations_connection_mode",
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'PAUSED')",
            name="ck_pos_integrations_status",
        ),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name="fk_pos_integrations_business_id"
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name="fk_pos_integrations_created_by_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_pos_integrations"),
        sa.UniqueConstraint("business_id", "name", name="uq_pos_integrations_business_name"),
        sa.UniqueConstraint("id", "business_id", name="uq_pos_integrations_id_business"),
    )

    op.create_table(
        "pos_location_mappings",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("integration_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_branch_key", sa.String(200), nullable=False),
        sa.Column("external_register_key", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name="fk_pos_location_mapping_business_id"
        ),
        sa.ForeignKeyConstraint(
            ["integration_id", "business_id"],
            ["pos_integrations.id", "pos_integrations.business_id"],
            name="fk_pos_location_mapping_integration_business",
        ),
        sa.ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_pos_location_mapping_branch_business",
        ),
        sa.ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name="fk_pos_location_mapping_register_business",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_pos_location_mappings"),
        sa.UniqueConstraint(
            "business_id",
            "integration_id",
            "external_branch_key",
            "external_register_key",
            name="uq_pos_location_external_pair",
        ),
        sa.UniqueConstraint("id", "business_id", name="uq_pos_location_mappings_id_business"),
    )
    op.create_index(
        "ix_pos_location_mappings_business_integration",
        "pos_location_mappings",
        ["business_id", "integration_id"],
    )

    op.create_table(
        "external_sales",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("integration_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("mapping_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_sale_id", sa.String(200), nullable=False),
        sa.Column("receipt_number", sa.String(200), nullable=True),
        sa.Column("total_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("imported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.CheckConstraint("total_amount > 0", name="ck_external_sales_total_positive"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_external_sales_currency_iso_format"),
        sa.CheckConstraint(
            "payload_hash ~ '^[0-9a-f]{64}$'", name="ck_external_sales_payload_hash"
        ),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name="fk_external_sales_business_id"
        ),
        sa.ForeignKeyConstraint(
            ["integration_id", "business_id"],
            ["pos_integrations.id", "pos_integrations.business_id"],
            name="fk_external_sales_integration_business",
        ),
        sa.ForeignKeyConstraint(
            ["mapping_id", "business_id"],
            ["pos_location_mappings.id", "pos_location_mappings.business_id"],
            name="fk_external_sales_mapping_business",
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
        sa.PrimaryKeyConstraint("id", name="pk_external_sales"),
        sa.UniqueConstraint(
            "business_id",
            "integration_id",
            "external_sale_id",
            name="uq_external_sales_source_identifier",
        ),
        sa.UniqueConstraint("id", "business_id", name="uq_external_sales_id_business"),
    )
    op.create_index(
        "ix_external_sales_business_occurred_at",
        "external_sales",
        ["business_id", "occurred_at"],
    )

    op.create_table(
        "external_sale_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_sale_record_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("line_number", sa.Integer(), nullable=False),
        sa.Column("external_product_id", sa.String(200), nullable=True),
        sa.Column("sku", sa.String(200), nullable=True),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("quantity", sa.Numeric(18, 3), nullable=False),
        sa.Column("unit_price", sa.Numeric(18, 2), nullable=False),
        sa.Column("line_total", sa.Numeric(18, 2), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("line_number > 0", name="ck_external_sale_items_line_positive"),
        sa.CheckConstraint("quantity > 0", name="ck_external_sale_items_quantity_positive"),
        sa.CheckConstraint("unit_price >= 0", name="ck_external_sale_items_unit_price_nonnegative"),
        sa.CheckConstraint("line_total >= 0", name="ck_external_sale_items_total_nonnegative"),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name="fk_external_sale_items_business_id"
        ),
        sa.ForeignKeyConstraint(
            ["external_sale_record_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_items_sale_business",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_sale_items"),
        sa.UniqueConstraint(
            "external_sale_record_id",
            "line_number",
            name="uq_external_sale_items_sale_line",
        ),
    )
    op.create_index(
        "ix_external_sale_items_business_sale",
        "external_sale_items",
        ["business_id", "external_sale_record_id"],
    )

    op.create_table(
        "external_sale_payment_matches",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("external_sale_record_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("matched_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("matched_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "source IN ('MANUAL', 'AUTO')",
            name="ck_external_sale_payment_matches_source",
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name="fk_external_sale_payment_matches_business_id",
        ),
        sa.ForeignKeyConstraint(
            ["external_sale_record_id", "business_id"],
            ["external_sales.id", "external_sales.business_id"],
            name="fk_external_sale_payment_match_sale_business",
        ),
        sa.ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_external_sale_payment_match_payment_business",
        ),
        sa.ForeignKeyConstraint(
            ["matched_by_user_id"],
            ["users.id"],
            name="fk_external_sale_payment_matches_user_id",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_external_sale_payment_matches"),
        sa.UniqueConstraint(
            "external_sale_record_id",
            name="uq_external_sale_payment_matches_sale",
        ),
        sa.UniqueConstraint(
            "payment_id",
            name="uq_external_sale_payment_matches_payment",
        ),
    )
    op.create_index(
        "ix_external_sale_payment_matches_business",
        "external_sale_payment_matches",
        ["business_id", "matched_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_external_sale_payment_matches_business",
        table_name="external_sale_payment_matches",
    )
    op.drop_table("external_sale_payment_matches")
    op.drop_index(
        "ix_external_sale_items_business_sale",
        table_name="external_sale_items",
    )
    op.drop_table("external_sale_items")
    op.drop_index(
        "ix_external_sales_business_occurred_at",
        table_name="external_sales",
    )
    op.drop_table("external_sales")
    op.drop_index(
        "ix_pos_location_mappings_business_integration",
        table_name="pos_location_mappings",
    )
    op.drop_table("pos_location_mappings")
    op.drop_table("pos_integrations")
