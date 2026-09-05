"""Add operational context foundation: branches, registers, and shifts.

Revision ID: 0003_operational_context
Revises: 0002_business_context
Create Date: 2026-09-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_operational_context"
down_revision: str | Sequence[str] | None = "0002_business_context"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create branches, registers, and shifts with operational invariants."""
    # 1. branches
    op.create_table(
        "branches",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("address_text", sa.String(length=500), nullable=True),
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
            "char_length(btrim(name)) > 0",
            name=op.f("ck_branches_name_not_blank"),
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE')",
            name=op.f("ck_branches_status"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_branches_business_id_businesses"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_branches")),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_branches_id_business_id")),
    )
    op.create_index(
        "ix_branches_business_id",
        "branches",
        ["business_id"],
        unique=False,
    )

    # 2. registers
    op.create_table(
        "registers",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("code", sa.String(length=50), nullable=False),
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
            "char_length(btrim(name)) > 0",
            name=op.f("ck_registers_name_not_blank"),
        ),
        sa.CheckConstraint(
            "char_length(btrim(code)) > 0",
            name=op.f("ck_registers_code_not_blank"),
        ),
        sa.CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE')",
            name=op.f("ck_registers_status"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_registers_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["branch_id"],
            ["branches.id"],
            name=op.f("fk_registers_branch_id_branches"),
        ),
        sa.ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name=op.f("fk_registers_branch_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_registers")),
        sa.UniqueConstraint("business_id", "code", name=op.f("uq_registers_business_id_code")),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_registers_id_business_id")),
    )
    op.create_index(
        "ix_registers_business_id",
        "registers",
        ["business_id"],
        unique=False,
    )
    op.create_index(
        "ix_registers_branch_id",
        "registers",
        ["branch_id"],
        unique=False,
    )

    # 3. shifts
    op.create_table(
        "shifts",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("opened_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("closed_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "opened_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("opening_cash", sa.Numeric(precision=18, scale=2), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="OPEN", nullable=False),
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
            "opening_cash >= 0",
            name=op.f("ck_shifts_opening_cash_non_negative"),
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'CLOSED')",
            name=op.f("ck_shifts_status"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_shifts_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["register_id"],
            ["registers.id"],
            name=op.f("fk_shifts_register_id_registers"),
        ),
        sa.ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name=op.f("fk_shifts_register_business"),
        ),
        sa.ForeignKeyConstraint(
            ["opened_by_user_id"],
            ["users.id"],
            name=op.f("fk_shifts_opened_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["closed_by_user_id"],
            ["users.id"],
            name=op.f("fk_shifts_closed_by_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_shifts")),
    )
    op.create_index(
        "ix_shifts_business_id",
        "shifts",
        ["business_id"],
        unique=False,
    )
    op.create_index(
        "ix_shifts_register_id",
        "shifts",
        ["register_id"],
        unique=False,
    )
    # Crucial Invariant: Only one active (OPEN) shift per register
    op.create_index(
        "uq_shifts_active_per_register",
        "shifts",
        ["register_id"],
        unique=True,
        postgresql_where=sa.text("status = 'OPEN'"),
    )


def downgrade() -> None:
    """Drop operational context tables in reverse dependency order."""
    op.drop_index("uq_shifts_active_per_register", table_name="shifts")
    op.drop_index("ix_shifts_register_id", table_name="shifts")
    op.drop_index("ix_shifts_business_id", table_name="shifts")
    op.drop_table("shifts")

    op.drop_index("ix_registers_branch_id", table_name="registers")
    op.drop_index("ix_registers_business_id", table_name="registers")
    op.drop_table("registers")

    op.drop_index("ix_branches_business_id", table_name="branches")
    op.drop_table("branches")
