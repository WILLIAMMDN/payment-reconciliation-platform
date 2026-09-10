"""Add durable normalized evidence extraction results.

Revision ID: 0008_evidence_extraction
Revises: 0007_digital_payment_evidence
Create Date: 2026-09-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_evidence_extraction"
down_revision: str | Sequence[str] | None = "0007_digital_payment_evidence"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the tenant-scoped, one-result-per-evidence extraction table."""
    op.create_table(
        "payment_evidence_extractions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evidence_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("engine", sa.String(64), nullable=False),
        sa.Column("engine_version", sa.String(128), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("raw_text", sa.Text(), nullable=True),
        sa.Column(
            "fields_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("overall_confidence", sa.Integer(), nullable=True),
        sa.Column("error_code", sa.String(64), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('PROCESSING', 'EXTRACTED', 'FAILED')",
            name=op.f("ck_payment_evidence_extractions_status"),
        ),
        sa.CheckConstraint(
            "attempts > 0",
            name=op.f("ck_payment_evidence_extractions_attempts_positive"),
        ),
        sa.CheckConstraint(
            "overall_confidence IS NULL OR (overall_confidence >= 0 AND overall_confidence <= 100)",
            name=op.f("ck_payment_evidence_extractions_confidence_range"),
        ),
        sa.CheckConstraint(
            "(status = 'PROCESSING' AND completed_at IS NULL AND error_code IS NULL) OR "
            "(status = 'EXTRACTED' AND completed_at IS NOT NULL AND error_code IS NULL "
            "AND overall_confidence IS NOT NULL) OR "
            "(status = 'FAILED' AND completed_at IS NOT NULL AND error_code IS NOT NULL)",
            name=op.f("ck_payment_evidence_extractions_completion_consistent"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_payment_evidence_extractions_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["evidence_id", "business_id"],
            ["payment_evidence.id", "payment_evidence.business_id"],
            name=op.f("fk_payment_evidence_extractions_evidence_business"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment_evidence_extractions")),
        sa.UniqueConstraint(
            "evidence_id",
            name=op.f("uq_payment_evidence_extractions_evidence_id"),
        ),
    )
    op.create_index(
        "ix_payment_evidence_extractions_business_id_evidence_id",
        "payment_evidence_extractions",
        ["business_id", "evidence_id"],
    )


def downgrade() -> None:
    """Remove durable evidence extraction results."""
    op.drop_index(
        "ix_payment_evidence_extractions_business_id_evidence_id",
        table_name="payment_evidence_extractions",
    )
    op.drop_table("payment_evidence_extractions")
