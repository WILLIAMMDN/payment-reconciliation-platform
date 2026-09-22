"""Cover external POS foreign keys with production indexes.

Revision ID: 0023_external_pos_fk_indexes
Revises: 0022_external_pos_sales
Create Date: 2026-09-19
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0023_external_pos_fk_indexes"
down_revision: str | Sequence[str] | None = "0022_external_pos_sales"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_INDEXES: tuple[tuple[str, str, list[str]], ...] = (
    (
        "ix_fk_0023_external_systems_created_by",
        "external_systems",
        ["created_by_user_id"],
    ),
    (
        "ix_fk_0023_external_location_system_business",
        "external_location_mappings",
        ["external_system_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_location_branch_business",
        "external_location_mappings",
        ["branch_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_location_register_business",
        "external_location_mappings",
        ["register_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_sales_system_business",
        "external_sales",
        ["external_system_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_sales_branch_business",
        "external_sales",
        ["branch_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_sales_register_business",
        "external_sales",
        ["register_id", "business_id"],
    ),
    (
        "ix_fk_0023_external_sales_imported_by",
        "external_sales",
        ["imported_by_user_id"],
    ),
    (
        "ix_fk_0023_external_sale_items_sale_business",
        "external_sale_items",
        ["external_sale_id", "business_id"],
    ),
    (
        "ix_fk_0023_payments_external_sale_business",
        "payments",
        ["external_sale_id", "business_id"],
    ),
)


def upgrade() -> None:
    """Cover each new 0022 foreign key in its constraint column order."""
    for name, table, columns in _INDEXES:
        op.create_index(name, table, columns)


def downgrade() -> None:
    """Remove only indexes introduced by this hardening revision."""
    for name, table, _columns in reversed(_INDEXES):
        op.drop_index(name, table_name=table)
