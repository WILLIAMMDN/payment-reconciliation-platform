"""Add historical currency snapshot to shifts.

Revision ID: 0004_shift_currency_snapshot
Revises: 0003_operational_context
Create Date: 2026-09-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_shift_currency_snapshot"
down_revision: str | Sequence[str] | None = "0003_operational_context"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add currency column to shifts, backfill from owning business, and enforce invariants."""
    # 1. Add currency column as nullable to allow backfill
    op.add_column(
        "shifts",
        sa.Column("currency", sa.String(length=3), nullable=True),
    )

    # 2. Backfill existing shifts from their owning business currency (do not hardcode)
    op.execute(
        sa.text(
            """
            UPDATE shifts
            SET currency = businesses.currency
            FROM businesses
            WHERE shifts.business_id = businesses.id
            """
        )
    )

    # 3. Enforce NOT NULL after backfill
    op.alter_column(
        "shifts",
        "currency",
        existing_type=sa.String(length=3),
        nullable=False,
    )

    # 4. Enforce ISO 4217 format constraint
    op.create_check_constraint(
        op.f("ck_shifts_currency_iso_format"),
        "shifts",
        "currency ~ '^[A-Z]{3}$'",
    )


def downgrade() -> None:
    """Revert shift currency column and constraints."""
    op.drop_constraint(
        op.f("ck_shifts_currency_iso_format"),
        "shifts",
        type_="check",
    )
    op.drop_column("shifts", "currency")
