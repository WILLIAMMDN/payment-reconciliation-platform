"""Add append-only reconciliation anomaly resolutions.

Revision ID: 0018_reconciliation_anomaly_resolutions
Revises: 0017_capture_v2_payment_workflow
Create Date: 2026-09-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0018_reconciliation_anomaly_resolutions"
down_revision: str | Sequence[str] | None = "0017_capture_v2_payment_workflow"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create append-only anomaly resolution records and audit-safe constraints."""
    op.create_unique_constraint(
        op.f("uq_reconciliation_anomalies_id_business_id"),
        "reconciliation_anomalies",
        ["id", "business_id"],
    )

    op.create_table(
        "reconciliation_anomaly_resolutions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reconciliation_run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("anomaly_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("resolved_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "char_length(btrim(reason)) >= 3 AND char_length(reason) <= 500",
            name=op.f("ck_reconciliation_anomaly_resolutions_reason_not_blank"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_reconciliation_anomaly_resolutions_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_reconciliation_anomaly_resolutions_shift_business"),
        ),
        sa.ForeignKeyConstraint(
            ["reconciliation_run_id", "business_id"],
            ["reconciliation_runs.id", "reconciliation_runs.business_id"],
            name=op.f("fk_reconciliation_anomaly_resolutions_run_business"),
        ),
        sa.ForeignKeyConstraint(
            ["anomaly_id", "business_id"],
            ["reconciliation_anomalies.id", "reconciliation_anomalies.business_id"],
            name=op.f("fk_reconciliation_anomaly_resolutions_anomaly_business"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id", "resolved_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name=op.f("fk_reconciliation_anomaly_resolutions_resolver_membership"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_reconciliation_anomaly_resolutions")),
        sa.UniqueConstraint(
            "anomaly_id",
            name=op.f("uq_reconciliation_anomaly_resolutions_anomaly_id"),
        ),
    )
    op.create_index(
        "ix_reconciliation_anomaly_resolutions_business_shift",
        "reconciliation_anomaly_resolutions",
        ["business_id", "shift_id"],
    )
    op.create_index(
        "ix_reconciliation_anomaly_resolutions_business_run",
        "reconciliation_anomaly_resolutions",
        ["business_id", "reconciliation_run_id"],
    )

    op.execute(
        """
        CREATE FUNCTION prevent_reconciliation_anomaly_resolution_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'reconciliation_anomaly_resolutions rows are append-only';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER reconciliation_anomaly_resolutions_append_only
        BEFORE UPDATE OR DELETE ON reconciliation_anomaly_resolutions
        FOR EACH ROW EXECUTE FUNCTION prevent_reconciliation_anomaly_resolution_mutation()
        """
    )


def downgrade() -> None:
    """Safely drop anomaly resolutions when no persisted history would be lost."""
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM reconciliation_anomaly_resolutions) THEN
                RAISE EXCEPTION
                    'cannot downgrade 0018 while anomaly resolutions exist';
            END IF;
        END;
        $$
        """
    )
    op.execute(
        "DROP TRIGGER reconciliation_anomaly_resolutions_append_only "
        "ON reconciliation_anomaly_resolutions"
    )
    op.execute("DROP FUNCTION prevent_reconciliation_anomaly_resolution_mutation()")
    op.drop_index(
        "ix_reconciliation_anomaly_resolutions_business_run",
        table_name="reconciliation_anomaly_resolutions",
    )
    op.drop_index(
        "ix_reconciliation_anomaly_resolutions_business_shift",
        table_name="reconciliation_anomaly_resolutions",
    )
    op.drop_table("reconciliation_anomaly_resolutions")
    op.drop_constraint(
        op.f("uq_reconciliation_anomalies_id_business_id"),
        "reconciliation_anomalies",
        type_="unique",
    )
