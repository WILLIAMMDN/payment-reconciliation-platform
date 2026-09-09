"""Add the FIN-001 cash Sale ledger and atomic command controls.

Revision ID: 0005_financial_cash_ledger
Revises: 0004_shift_currency_snapshot
Create Date: 2026-09-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_financial_cash_ledger"
down_revision: str | Sequence[str] | None = "0004_shift_currency_snapshot"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> tuple[sa.Column[object], sa.Column[object]]:
    return (
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def upgrade() -> None:
    """Create only the persistence required by FIN-001."""
    op.create_unique_constraint(
        op.f("uq_shifts_id_business_id"),
        "shifts",
        ["id", "business_id"],
    )

    op.create_table(
        "sales",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("register_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sale_number", sa.String(), nullable=False),
        sa.Column("total_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(16), server_default="RECORDED", nullable=False),
        *_timestamps(),
        sa.CheckConstraint(
            "char_length(btrim(sale_number)) > 0", name=op.f("ck_sales_number_not_blank")
        ),
        sa.CheckConstraint("total_amount > 0", name=op.f("ck_sales_total_amount_positive")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_sales_currency_iso_format")),
        sa.CheckConstraint("status = 'RECORDED'", name=op.f("ck_sales_status")),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name=op.f("fk_sales_business_id_businesses")
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_sales_created_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name=op.f("fk_sales_branch_business"),
        ),
        sa.ForeignKeyConstraint(
            ["register_id", "business_id"],
            ["registers.id", "registers.business_id"],
            name=op.f("fk_sales_register_business"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_sales_shift_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_sales")),
        sa.UniqueConstraint(
            "business_id", "sale_number", name=op.f("uq_sales_business_id_sale_number")
        ),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_sales_id_business_id")),
    )
    op.create_index("ix_sales_business_id_shift_id", "sales", ["business_id", "shift_id"])

    op.create_table(
        "payments",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("method", sa.String(16), nullable=False),
        sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("verification_status", sa.String(24), nullable=False),
        *_timestamps(),
        sa.CheckConstraint("method = 'CASH'", name=op.f("ck_payments_method")),
        sa.CheckConstraint("amount > 0", name=op.f("ck_payments_amount_positive")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_payments_currency_iso_format")),
        sa.CheckConstraint("verification_status = 'RECORDED'", name=op.f("ck_payments_status")),
        sa.ForeignKeyConstraint(
            ["business_id"], ["businesses.id"], name=op.f("fk_payments_business_id_businesses")
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_payments_created_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_payments_shift_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payments")),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_payments_id_business_id")),
    )
    op.create_index("ix_payments_business_id_shift_id", "payments", ["business_id", "shift_id"])

    op.create_table(
        "payment_allocations",
        sa.Column("payment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sale_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("allocated_amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.CheckConstraint(
            "allocated_amount > 0", name=op.f("ck_payment_allocations_amount_positive")
        ),
        sa.CheckConstraint(
            "currency ~ '^[A-Z]{3}$'",
            name=op.f("ck_payment_allocations_currency_iso_format"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_payment_allocations_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_payment_allocations_payment_business"),
        ),
        sa.ForeignKeyConstraint(
            ["sale_id", "business_id"],
            ["sales.id", "sales.business_id"],
            name=op.f("fk_payment_allocations_sale_business"),
        ),
        sa.PrimaryKeyConstraint("payment_id", name=op.f("pk_payment_allocations")),
        sa.UniqueConstraint(
            "business_id",
            "sale_id",
            name=op.f("uq_payment_allocations_business_id_sale_id"),
        ),
    )
    op.create_index("ix_payment_allocations_business_id", "payment_allocations", ["business_id"])

    op.create_table(
        "cash_movements",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("shift_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("type", sa.String(16), nullable=False),
        sa.Column("amount", sa.Numeric(18, 2), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("reason", sa.String(), nullable=False),
        sa.Column("reverses_cash_movement_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        *_timestamps(),
        sa.CheckConstraint(
            "type IN ('CASH_IN', 'PAYOUT', 'CASH_DROP', 'REVERSAL')",
            name=op.f("ck_cash_movements_type"),
        ),
        sa.CheckConstraint("amount > 0", name=op.f("ck_cash_movements_amount_positive")),
        sa.CheckConstraint(
            "currency ~ '^[A-Z]{3}$'", name=op.f("ck_cash_movements_currency_iso_format")
        ),
        sa.CheckConstraint(
            "char_length(btrim(reason)) > 0", name=op.f("ck_cash_movements_reason_not_blank")
        ),
        sa.CheckConstraint(
            "(type = 'REVERSAL' AND reverses_cash_movement_id IS NOT NULL) OR "
            "(type <> 'REVERSAL' AND reverses_cash_movement_id IS NULL)",
            name=op.f("ck_cash_movements_reversal_target"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_cash_movements_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_cash_movements_created_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name=op.f("fk_cash_movements_shift_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cash_movements")),
        sa.UniqueConstraint(
            "id",
            "shift_id",
            "business_id",
            name=op.f("uq_cash_movements_id_shift_business"),
        ),
        sa.UniqueConstraint(
            "reverses_cash_movement_id", name=op.f("uq_cash_movements_reverses_movement")
        ),
    )
    op.create_foreign_key(
        op.f("fk_cash_movements_reversal_target"),
        "cash_movements",
        "cash_movements",
        ["reverses_cash_movement_id", "shift_id", "business_id"],
        ["id", "shift_id", "business_id"],
    )
    op.create_index(
        "ix_cash_movements_business_id_shift_id",
        "cash_movements",
        ["business_id", "shift_id"],
    )

    op.create_table(
        "idempotency_keys",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("command_name", sa.String(64), nullable=False),
        sa.Column("target_id", sa.Text(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("response_status", sa.Integer(), nullable=True),
        sa.Column("response_body", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("result_entity_type", sa.String(64), nullable=True),
        sa.Column("result_entity_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("char_length(key) > 0", name=op.f("ck_idempotency_keys_key_not_empty")),
        sa.CheckConstraint(
            "(response_status IS NULL AND response_body IS NULL AND completed_at IS NULL) OR "
            "(response_status IS NOT NULL AND response_body IS NOT NULL "
            "AND completed_at IS NOT NULL)",
            name=op.f("ck_idempotency_keys_completion_consistent"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_idempotency_keys_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name=op.f("fk_idempotency_keys_actor_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_idempotency_keys")),
        sa.UniqueConstraint("business_id", "key", name=op.f("uq_idempotency_keys_business_id_key")),
    )
    op.create_index("ix_idempotency_keys_business_id", "idempotency_keys", ["business_id"])

    op.create_table(
        "audit_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("entity_type", sa.String(64), nullable=False),
        sa.Column("entity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("request_id", sa.String(128), nullable=False),
        sa.Column("before_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("after_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_audit_events_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name=op.f("fk_audit_events_actor_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_events")),
    )
    op.create_index(
        "ix_audit_events_business_id_occurred_at",
        "audit_events",
        ["business_id", "occurred_at"],
    )

    op.create_table(
        "outbox_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("aggregate_type", sa.String(64), nullable=False),
        sa.Column("aggregate_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.CheckConstraint("attempts >= 0", name=op.f("ck_outbox_events_attempts_non_negative")),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_outbox_events_business_id_businesses"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outbox_events")),
    )
    op.create_index(
        "ix_outbox_events_unpublished", "outbox_events", ["published_at", "occurred_at"]
    )


def downgrade() -> None:
    """Remove FIN-001 structures in reverse dependency order."""
    op.drop_index("ix_outbox_events_unpublished", table_name="outbox_events")
    op.drop_table("outbox_events")
    op.drop_index("ix_audit_events_business_id_occurred_at", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_index("ix_idempotency_keys_business_id", table_name="idempotency_keys")
    op.drop_table("idempotency_keys")
    op.drop_index("ix_cash_movements_business_id_shift_id", table_name="cash_movements")
    op.drop_table("cash_movements")
    op.drop_index("ix_payment_allocations_business_id", table_name="payment_allocations")
    op.drop_table("payment_allocations")
    op.drop_index("ix_payments_business_id_shift_id", table_name="payments")
    op.drop_table("payments")
    op.drop_index("ix_sales_business_id_shift_id", table_name="sales")
    op.drop_table("sales")
    op.drop_constraint(op.f("uq_shifts_id_business_id"), "shifts", type_="unique")
