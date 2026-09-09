"""Add immutable cash close reconciliation snapshots.

Revision ID: 0006_cash_close_reconciliation
Revises: 0005_financial_cash_ledger
Create Date: 2026-09-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_cash_close_reconciliation"
down_revision: str | Sequence[str] | None = "0005_financial_cash_ledger"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create only the immutable snapshot required by FIN-002."""
    op.create_table(
        "cash_closes",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("opening_cash", sa.Numeric(18, 2), nullable=False),
        sa.Column("cash_payments", sa.Numeric(18, 2), nullable=False),
        sa.Column("net_cash_in", sa.Numeric(18, 2), nullable=False),
        sa.Column("net_payouts", sa.Numeric(18, 2), nullable=False),
        sa.Column("net_cash_drops", sa.Numeric(18, 2), nullable=False),
        sa.Column("cash_refunds", sa.Numeric(18, 2), nullable=False),
        sa.Column("expected_cash", sa.Numeric(18, 2), nullable=False),
        sa.Column("observed_cash", sa.Numeric(18, 2), nullable=False),
        sa.Column("difference_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("closed_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "currency ~ '^[A-Z]{3}$'", name=op.f("ck_cash_closes_currency_iso_format")
        ),
        sa.CheckConstraint(
            "opening_cash >= 0", name=op.f("ck_cash_closes_opening_cash_non_negative")
        ),
        sa.CheckConstraint(
            "cash_payments >= 0", name=op.f("ck_cash_closes_cash_payments_non_negative")
        ),
        sa.CheckConstraint(
            "net_cash_in >= 0", name=op.f("ck_cash_closes_net_cash_in_non_negative")
        ),
        sa.CheckConstraint(
            "net_payouts >= 0", name=op.f("ck_cash_closes_net_payouts_non_negative")
        ),
        sa.CheckConstraint(
            "net_cash_drops >= 0", name=op.f("ck_cash_closes_net_cash_drops_non_negative")
        ),
        sa.CheckConstraint("cash_refunds = 0", name=op.f("ck_cash_closes_cash_refunds_zero")),
        sa.CheckConstraint(
            "observed_cash >= 0", name=op.f("ck_cash_closes_observed_cash_non_negative")
        ),
        sa.CheckConstraint(
            "expected_cash = opening_cash + cash_payments + net_cash_in "
            "- cash_refunds - net_payouts - net_cash_drops",
            name=op.f("ck_cash_closes_expected_formula"),
        ),
        sa.CheckConstraint(
            "difference_amount = observed_cash - expected_cash",
            name=op.f("ck_cash_closes_difference_formula"),
        ),
        sa.CheckConstraint(
            "(difference_amount = 0 AND status = 'BALANCED') OR "
            "(difference_amount <> 0 AND status = 'DIFFERENCE')",
            name=op.f("ck_cash_closes_status_matches_difference"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_cash_closes_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["closed_by_user_id"],
            ["users.id"],
            name=op.f("fk_cash_closes_closed_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_cash_closes_shift_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cash_closes")),
        sa.UniqueConstraint("shift_id", name=op.f("uq_cash_closes_shift_id")),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_cash_closes_id_business_id")),
    )
    op.create_index(
        "ix_cash_closes_business_id_shift_id",
        "cash_closes",
        ["business_id", "shift_id"],
    )


def downgrade() -> None:
    """Remove the FIN-002 close snapshot."""
    op.drop_index("ix_cash_closes_business_id_shift_id", table_name="cash_closes")
    op.drop_table("cash_closes")
