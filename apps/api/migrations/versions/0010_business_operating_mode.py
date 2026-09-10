"""Add business operating mode and actor-scoped bootstrap idempotency.

Revision ID: 0010_business_operating_mode
Revises: 0009_evidence_human_review
Create Date: 2026-09-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_business_operating_mode"
down_revision: str | Sequence[str] | None = "0009_evidence_human_review"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Backfill product mode and enforce safe business-creation retries."""
    op.add_column(
        "businesses",
        sa.Column("operating_mode", sa.String(length=8), nullable=True),
    )
    op.execute(
        sa.text(
            "UPDATE businesses AS business "
            "SET operating_mode = CASE "
            "WHEN (SELECT count(*) FROM memberships AS membership "
            "WHERE membership.business_id = business.id) > 1 "
            "THEN 'TEAM' ELSE 'SOLO' END"
        )
    )
    op.alter_column(
        "businesses",
        "operating_mode",
        existing_type=sa.String(length=8),
        nullable=False,
        server_default="SOLO",
    )
    op.create_check_constraint(
        op.f("ck_businesses_operating_mode"),
        "businesses",
        "operating_mode IN ('SOLO', 'TEAM')",
    )
    op.create_index(
        "uq_idempotency_keys_create_business_actor_key",
        "idempotency_keys",
        ["actor_user_id", "key"],
        unique=True,
        postgresql_where=sa.text("command_name = 'CREATE_BUSINESS'"),
    )


def downgrade() -> None:
    """Remove bootstrap actor-key uniqueness and persisted operating mode."""
    op.drop_index(
        "uq_idempotency_keys_create_business_actor_key",
        table_name="idempotency_keys",
    )
    op.drop_constraint(
        op.f("ck_businesses_operating_mode"),
        "businesses",
        type_="check",
    )
    op.drop_column("businesses", "operating_mode")
