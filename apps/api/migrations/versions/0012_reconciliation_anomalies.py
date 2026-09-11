"""Add durable reconciliation runs and explainable anomaly snapshots.

Revision ID: 0012_reconciliation_anomalies
Revises: 0011_payment_duplicate_candidates
Create Date: 2026-09-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012_reconciliation_anomalies"
down_revision: str | Sequence[str] | None = "0011_payment_duplicate_candidates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create tenant-safe append-preserved Shift reconciliation snapshots."""
    op.create_table(
        "reconciliation_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("request_id", sa.String(length=128), nullable=False),
        sa.Column("cash_close_difference", sa.Numeric(precision=19, scale=4), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'COMPLETED', 'FAILED')",
            name=op.f("ck_reconciliation_runs_status"),
        ),
        sa.CheckConstraint(
            "(status = 'RUNNING' AND completed_at IS NULL) OR "
            "(status IN ('COMPLETED', 'FAILED') AND completed_at IS NOT NULL)",
            name=op.f("ck_reconciliation_runs_completion_consistent"),
        ),
        sa.CheckConstraint(
            "char_length(btrim(request_id)) > 0",
            name=op.f("ck_reconciliation_runs_request_id_not_blank"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_reconciliation_runs_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_reconciliation_runs_shift_business"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id", "created_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name=op.f("fk_reconciliation_runs_creator_membership"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_reconciliation_runs")),
        sa.UniqueConstraint(
            "id",
            "business_id",
            name=op.f("uq_reconciliation_runs_id_business_id"),
        ),
    )
    op.create_index(
        "ix_reconciliation_runs_business_shift_completed",
        "reconciliation_runs",
        ["business_id", "shift_id", "status", "completed_at"],
    )

    op.create_table(
        "reconciliation_anomalies",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reconciliation_run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("type", sa.String(length=40), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("sale_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("payment_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("related_payment_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("expected_amount", sa.Numeric(precision=19, scale=4), nullable=True),
        sa.Column("observed_amount", sa.Numeric(precision=19, scale=4), nullable=True),
        sa.Column("currency", sa.String(length=3), nullable=True),
        sa.Column(
            "details_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "type IN ('SALE_WITHOUT_PAYMENT', 'PAYMENT_WITHOUT_SALE', "
            "'POSSIBLE_DUPLICATE_PAYMENT', 'CONFIRMED_DUPLICATE_PAYMENT', "
            "'PAYMENT_AMOUNT_MISMATCH', 'DECLARED_METHOD_MISMATCH')",
            name=op.f("ck_reconciliation_anomalies_type"),
        ),
        sa.CheckConstraint(
            "status = 'OPEN'",
            name=op.f("ck_reconciliation_anomalies_status"),
        ),
        sa.CheckConstraint(
            "expected_amount IS NULL OR expected_amount >= 0",
            name=op.f("ck_reconciliation_anomalies_expected_non_negative"),
        ),
        sa.CheckConstraint(
            "observed_amount IS NULL OR observed_amount >= 0",
            name=op.f("ck_reconciliation_anomalies_observed_non_negative"),
        ),
        sa.CheckConstraint(
            "currency IS NULL OR currency ~ '^[A-Z]{3}$'",
            name=op.f("ck_reconciliation_anomalies_currency_iso_format"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(details_json) = 'object' AND details_json ? 'reason_code'",
            name=op.f("ck_reconciliation_anomalies_details"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_reconciliation_anomalies_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["reconciliation_run_id", "business_id"],
            ["reconciliation_runs.id", "reconciliation_runs.business_id"],
            name=op.f("fk_reconciliation_anomalies_run_business"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_reconciliation_anomalies_shift_business"),
        ),
        sa.ForeignKeyConstraint(
            ["sale_id", "business_id"],
            ["sales.id", "sales.business_id"],
            name=op.f("fk_reconciliation_anomalies_sale_business"),
        ),
        sa.ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_reconciliation_anomalies_payment_business"),
        ),
        sa.ForeignKeyConstraint(
            ["related_payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_reconciliation_anomalies_related_payment_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_reconciliation_anomalies")),
    )
    op.create_index(
        "ix_reconciliation_anomalies_business_run_type",
        "reconciliation_anomalies",
        ["business_id", "reconciliation_run_id", "type"],
    )

    op.execute(
        """
        CREATE FUNCTION protect_reconciliation_run_history()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'reconciliation_runs rows cannot be deleted';
            END IF;
            IF OLD.status <> 'RUNNING'
               OR NEW.status NOT IN ('COMPLETED', 'FAILED')
               OR NEW.completed_at IS NULL
               OR NEW.id IS DISTINCT FROM OLD.id
               OR NEW.business_id IS DISTINCT FROM OLD.business_id
               OR NEW.shift_id IS DISTINCT FROM OLD.shift_id
               OR NEW.started_at IS DISTINCT FROM OLD.started_at
               OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
               OR NEW.request_id IS DISTINCT FROM OLD.request_id
               OR NEW.cash_close_difference IS DISTINCT FROM OLD.cash_close_difference
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION 'completed reconciliation_runs rows are immutable';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER reconciliation_runs_history_guard
        BEFORE UPDATE OR DELETE ON reconciliation_runs
        FOR EACH ROW EXECUTE FUNCTION protect_reconciliation_run_history()
        """
    )
    op.execute(
        """
        CREATE FUNCTION prevent_reconciliation_anomaly_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'reconciliation_anomalies rows are append-only';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER reconciliation_anomalies_append_only
        BEFORE UPDATE OR DELETE ON reconciliation_anomalies
        FOR EACH ROW EXECUTE FUNCTION prevent_reconciliation_anomaly_mutation()
        """
    )


def downgrade() -> None:
    """Remove reconciliation snapshots while preserving the prior schema."""
    op.execute(
        "DROP TRIGGER reconciliation_anomalies_append_only ON reconciliation_anomalies"
    )
    op.execute("DROP FUNCTION prevent_reconciliation_anomaly_mutation()")
    op.execute("DROP TRIGGER reconciliation_runs_history_guard ON reconciliation_runs")
    op.execute("DROP FUNCTION protect_reconciliation_run_history()")
    op.drop_index(
        "ix_reconciliation_anomalies_business_run_type",
        table_name="reconciliation_anomalies",
    )
    op.drop_table("reconciliation_anomalies")
    op.drop_index(
        "ix_reconciliation_runs_business_shift_completed",
        table_name="reconciliation_runs",
    )
    op.drop_table("reconciliation_runs")
