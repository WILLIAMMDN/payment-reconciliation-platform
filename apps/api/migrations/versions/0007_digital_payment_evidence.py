"""Add digital payment methods and payment evidence ingestion.

Revision ID: 0007_digital_payment_evidence
Revises: 0006_cash_close_reconciliation
Create Date: 2026-09-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_digital_payment_evidence"
down_revision: str | Sequence[str] | None = "0006_cash_close_reconciliation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Expand payments method and duplicate status, and create payment_evidence table."""
    # 1. Expand payments method check constraint
    op.drop_constraint("ck_payments_method", "payments", type_="check")
    op.create_check_constraint(
        "ck_payments_method",
        "payments",
        "method IN ('CASH', 'YAPE', 'PLIN', 'BANK_TRANSFER')",
    )

    # 2. Add duplicate_status to payments
    op.add_column(
        "payments",
        sa.Column("duplicate_status", sa.String(32), server_default="NONE", nullable=False),
    )
    op.create_check_constraint(
        "ck_payments_duplicate_status",
        "payments",
        "duplicate_status IN ("
        "'NONE', 'POSSIBLE_DUPLICATE', 'CONFIRMED_DUPLICATE', 'RESOLVED_NOT_DUPLICATE'"
        ")",
    )

    # 3. Create payment_evidence table
    op.create_table(
        "payment_evidence",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("payment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("storage_key", sa.String(512), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("mime_type", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("evidence_type", sa.String(32), nullable=False),
        sa.Column("capture_source", sa.String(32), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name=op.f("ck_payment_evidence_mime_type"),
        ),
        sa.CheckConstraint(
            "size_bytes > 0 AND size_bytes <= 10485760",
            name=op.f("ck_payment_evidence_size_bytes"),
        ),
        sa.CheckConstraint(
            "evidence_type = 'PAYMENT_RECEIPT'",
            name=op.f("ck_payment_evidence_type"),
        ),
        sa.CheckConstraint(
            "capture_source IN ('CAMERA', 'FILE')",
            name=op.f("ck_payment_evidence_capture_source"),
        ),
        sa.CheckConstraint(
            "status IN ('UPLOADED', 'PROCESSING', 'EXTRACTED', 'FAILED', 'REVIEWED')",
            name=op.f("ck_payment_evidence_status"),
        ),
        sa.CheckConstraint(
            "sha256 ~ '^[0-9a-f]{64}$'",
            name=op.f("ck_payment_evidence_sha256"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_payment_evidence_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name=op.f("fk_payment_evidence_payment_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment_evidence")),
        sa.UniqueConstraint("id", "business_id", name=op.f("uq_payment_evidence_id_business_id")),
        sa.UniqueConstraint(
            "business_id", "storage_key", name=op.f("uq_payment_evidence_business_id_storage_key")
        ),
    )
    op.create_index(
        "ix_payment_evidence_business_id_payment_id",
        "payment_evidence",
        ["business_id", "payment_id"],
    )
    op.create_index(
        "ix_payment_evidence_business_id_sha256",
        "payment_evidence",
        ["business_id", "sha256"],
    )


def downgrade() -> None:
    """Revert payment_evidence table and payment column/constraint additions."""
    op.drop_index("ix_payment_evidence_business_id_sha256", table_name="payment_evidence")
    op.drop_index("ix_payment_evidence_business_id_payment_id", table_name="payment_evidence")
    op.drop_table("payment_evidence")

    op.drop_constraint("ck_payments_duplicate_status", "payments", type_="check")
    op.drop_column("payments", "duplicate_status")

    op.drop_constraint("ck_payments_method", "payments", type_="check")
    op.create_check_constraint(
        "ck_payments_method",
        "payments",
        "method = 'CASH'",
    )
