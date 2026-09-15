"""Add workflow mode and standalone digital Payment declarations.

Revision ID: 0017_capture_v2_payment_workflow
Revises: 0016_plan_subscriptions
Create Date: 2026-09-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017_capture_v2_payment_workflow"
down_revision: str | Sequence[str] | None = "0016_plan_subscriptions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Preserve FULL defaults while enabling safe shiftless digital capture."""
    op.add_column(
        "businesses",
        sa.Column(
            "workflow_mode",
            sa.String(length=16),
            server_default="FULL",
            nullable=False,
        ),
    )
    op.create_check_constraint(
        op.f("ck_businesses_workflow_mode"),
        "businesses",
        "workflow_mode IN ('FULL', 'DIGITAL_ONLY')",
    )

    op.add_column(
        "payments",
        sa.Column(
            "source",
            sa.String(length=24),
            server_default="QADRA_SALE",
            nullable=False,
        ),
    )
    op.add_column(
        "payments",
        sa.Column("client_capture_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.alter_column(
        "payments",
        "shift_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )
    op.create_check_constraint(
        op.f("ck_payments_source"),
        "payments",
        "source IN ('QADRA_SALE', 'QUICK_CAPTURE', 'EXTERNAL_SYSTEM')",
    )
    op.create_check_constraint(
        op.f("ck_payments_source_context"),
        "payments",
        "(source = 'QADRA_SALE' AND shift_id IS NOT NULL "
        "AND client_capture_id IS NULL) OR "
        "(source = 'QUICK_CAPTURE' AND shift_id IS NULL "
        "AND method <> 'CASH' AND client_capture_id IS NOT NULL) OR "
        "(source = 'EXTERNAL_SYSTEM' AND method <> 'CASH')",
    )
    op.create_unique_constraint(
        op.f("uq_payments_business_client_capture"),
        "payments",
        ["business_id", "client_capture_id"],
    )
    op.create_index(
        "ix_payments_business_occurred_method",
        "payments",
        ["business_id", "occurred_at", "method"],
    )


def downgrade() -> None:
    """Remove Capture V2 columns only when no standalone history would be lost."""
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM payments WHERE source <> 'QADRA_SALE') THEN
                RAISE EXCEPTION
                    'cannot downgrade 0017 while standalone or external payments exist';
            END IF;
        END;
        $$
        """
    )
    op.drop_index("ix_payments_business_occurred_method", table_name="payments")
    op.drop_constraint(
        op.f("uq_payments_business_client_capture"),
        "payments",
        type_="unique",
    )
    op.drop_constraint(op.f("ck_payments_source_context"), "payments", type_="check")
    op.drop_constraint(op.f("ck_payments_source"), "payments", type_="check")
    op.alter_column(
        "payments",
        "shift_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
    op.drop_column("payments", "client_capture_id")
    op.drop_column("payments", "source")

    op.drop_constraint(op.f("ck_businesses_workflow_mode"), "businesses", type_="check")
    op.drop_column("businesses", "workflow_mode")
