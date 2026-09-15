"""Add global plan catalog and tenant-scoped SaaS subscriptions.

Revision ID: 0015_plan_subscriptions
Revises: 0014_guard_search_path
Create Date: 2026-09-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_plan_subscriptions"
down_revision: str | Sequence[str] | None = "0014_guard_search_path"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create typed plan and subscription records without seeding commercial data."""
    op.create_table(
        "plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("display_name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("is_visible", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "code ~ '^[A-Z][A-Z0-9_]{0,63}$'",
            name=op.f("ck_plans_code_format"),
        ),
        sa.CheckConstraint(
            "char_length(btrim(display_name)) > 0",
            name=op.f("ck_plans_display_name_not_blank"),
        ),
        sa.CheckConstraint(
            "sort_order >= 0",
            name=op.f("ck_plans_sort_order_non_negative"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plans")),
        sa.UniqueConstraint("code", name=op.f("uq_plans_code")),
    )
    op.create_index(
        "ix_plans_catalog",
        "plans",
        ["is_visible", "is_active", "sort_order"],
    )

    op.create_table(
        "plan_entitlements",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.String(length=128), nullable=False),
        sa.Column("display_name", sa.String(length=160), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=True),
        sa.Column("value_type", sa.String(length=16), nullable=False),
        sa.Column("boolean_value", sa.Boolean(), nullable=True),
        sa.Column("limit_value", sa.BigInteger(), nullable=True),
        sa.Column("is_visible", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        sa.CheckConstraint(
            "key ~ '^[a-z][a-z0-9_.-]{0,127}$'",
            name=op.f("ck_plan_entitlements_key_format"),
        ),
        sa.CheckConstraint(
            "char_length(btrim(display_name)) > 0",
            name=op.f("ck_plan_entitlements_display_name_not_blank"),
        ),
        sa.CheckConstraint(
            "value_type IN ('BOOLEAN', 'LIMIT')",
            name=op.f("ck_plan_entitlements_value_type"),
        ),
        sa.CheckConstraint(
            "(value_type = 'BOOLEAN' AND boolean_value IS NOT NULL "
            "AND limit_value IS NULL) OR "
            "(value_type = 'LIMIT' AND boolean_value IS NULL "
            "AND limit_value IS NOT NULL)",
            name=op.f("ck_plan_entitlements_typed_value"),
        ),
        sa.CheckConstraint(
            "limit_value IS NULL OR limit_value >= 0",
            name=op.f("ck_plan_entitlements_limit_non_negative"),
        ),
        sa.CheckConstraint(
            "sort_order >= 0",
            name=op.f("ck_plan_entitlements_sort_order_non_negative"),
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"],
            ["plans.id"],
            name=op.f("fk_plan_entitlements_plan_id_plans"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_plan_entitlements")),
        sa.UniqueConstraint("plan_id", "key", name=op.f("uq_plan_entitlements_plan_id_key")),
    )
    op.create_index(
        "ix_plan_entitlements_plan_order",
        "plan_entitlements",
        ["plan_id", "sort_order", "key"],
    )

    op.create_table(
        "business_subscriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="ACTIVE", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE')",
            name=op.f("ck_business_subscriptions_status"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_business_subscriptions_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["plan_id"],
            ["plans.id"],
            name=op.f("fk_business_subscriptions_plan_id_plans"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_business_subscriptions")),
        sa.UniqueConstraint("business_id", name=op.f("uq_business_subscriptions_business_id")),
    )
    op.create_index(
        "ix_business_subscriptions_business_status",
        "business_subscriptions",
        ["business_id", "status"],
    )


def downgrade() -> None:
    """Remove subscription structures in reverse dependency order."""
    op.drop_index(
        "ix_business_subscriptions_business_status",
        table_name="business_subscriptions",
    )
    op.drop_table("business_subscriptions")
    op.drop_index("ix_plan_entitlements_plan_order", table_name="plan_entitlements")
    op.drop_table("plan_entitlements")
    op.drop_index("ix_plans_catalog", table_name="plans")
    op.drop_table("plans")
