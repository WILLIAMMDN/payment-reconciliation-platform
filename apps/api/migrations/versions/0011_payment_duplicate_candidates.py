"""Add explainable duplicate candidates and system audit actors.

Revision ID: 0011_payment_duplicate_candidates
Revises: 0010_business_operating_mode
Create Date: 2026-09-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011_payment_duplicate_candidates"
down_revision: str | Sequence[str] | None = "0010_business_operating_mode"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create tenant-safe candidate pairs and represent automatic audit actors."""
    # Alembic's default VARCHAR(32) cannot hold this contract-mandated revision id.
    op.alter_column(
        "alembic_version",
        "version_num",
        existing_type=sa.String(length=32),
        type_=sa.String(length=64),
        existing_nullable=False,
    )
    op.add_column(
        "audit_events",
        sa.Column("actor_type", sa.String(length=16), server_default="USER", nullable=False),
    )
    op.alter_column(
        "audit_events",
        "actor_user_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )
    op.create_check_constraint(
        op.f("ck_audit_events_actor_consistent"),
        "audit_events",
        "(actor_type = 'USER' AND actor_user_id IS NOT NULL) OR "
        "(actor_type = 'SYSTEM' AND actor_user_id IS NULL)",
    )

    op.create_table(
        "payment_duplicate_candidates",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payment_a_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payment_b_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("detected_by", sa.String(length=32), nullable=False),
        sa.Column(
            "signals_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "payment_a_id < payment_b_id",
            name=op.f("ck_payment_duplicate_candidates_ordered_pair"),
        ),
        sa.CheckConstraint(
            "detected_by = 'AUTOMATIC_BASIC_V1'",
            name=op.f("ck_payment_duplicate_candidates_detected_by"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(signals_json) = 'array' AND jsonb_array_length(signals_json) > 0",
            name=op.f("ck_payment_duplicate_candidates_signals"),
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'SUPERSEDED')",
            name=op.f("ck_payment_duplicate_candidates_status"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_payment_duplicate_candidates_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["payment_a_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_payment_duplicate_candidates_payment_a_business"),
        ),
        sa.ForeignKeyConstraint(
            ["payment_b_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_payment_duplicate_candidates_payment_b_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment_duplicate_candidates")),
        sa.UniqueConstraint(
            "business_id",
            "payment_a_id",
            "payment_b_id",
            name=op.f("uq_payment_duplicate_candidates_business_pair"),
        ),
    )
    op.create_index(
        "ix_payment_duplicate_candidates_business_payment_a_status",
        "payment_duplicate_candidates",
        ["business_id", "payment_a_id", "status"],
    )
    op.create_index(
        "ix_payment_duplicate_candidates_business_payment_b_status",
        "payment_duplicate_candidates",
        ["business_id", "payment_b_id", "status"],
    )


def downgrade() -> None:
    """Remove duplicate candidates and system audit actor support."""
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM audit_events WHERE actor_type = 'SYSTEM') THEN
                RAISE EXCEPTION
                    'cannot downgrade 0011 while SYSTEM audit events exist';
            END IF;
        END;
        $$
        """
    )
    op.drop_index(
        "ix_payment_duplicate_candidates_business_payment_b_status",
        table_name="payment_duplicate_candidates",
    )
    op.drop_index(
        "ix_payment_duplicate_candidates_business_payment_a_status",
        table_name="payment_duplicate_candidates",
    )
    op.drop_table("payment_duplicate_candidates")

    op.drop_constraint(
        op.f("ck_audit_events_actor_consistent"),
        "audit_events",
        type_="check",
    )
    op.alter_column(
        "audit_events",
        "actor_user_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
    op.drop_column("audit_events", "actor_type")
    # Keep Alembic's internal column widened: it still contains this revision id
    # until Alembic updates it to 0010 after downgrade() returns.
