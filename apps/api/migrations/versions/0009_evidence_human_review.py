"""Add append-only human evidence review history.

Revision ID: 0009_evidence_human_review
Revises: 0008_evidence_extraction
Create Date: 2026-09-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_evidence_human_review"
down_revision: str | Sequence[str] | None = "0008_evidence_extraction"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create tenant-safe review history and enforce immutable revisions."""
    op.create_unique_constraint(
        op.f("uq_payment_evidence_extractions_id_evidence_business"),
        "payment_evidence_extractions",
        ["id", "evidence_id", "business_id"],
    )
    op.create_table(
        "payment_evidence_reviews",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("evidence_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("extraction_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("reviewed_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("corrections_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("effective_fields_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "revision > 0", name=op.f("ck_payment_evidence_reviews_revision_positive")
        ),
        sa.ForeignKeyConstraint(
            ["evidence_id", "business_id"],
            ["payment_evidence.id", "payment_evidence.business_id"],
            name=op.f("fk_payment_evidence_reviews_evidence_business"),
        ),
        sa.ForeignKeyConstraint(
            ["extraction_id", "evidence_id", "business_id"],
            [
                "payment_evidence_extractions.id",
                "payment_evidence_extractions.evidence_id",
                "payment_evidence_extractions.business_id",
            ],
            name=op.f("fk_payment_evidence_reviews_extraction_evidence_business"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id", "reviewed_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name=op.f("fk_payment_evidence_reviews_reviewer_membership"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment_evidence_reviews")),
        sa.UniqueConstraint(
            "evidence_id",
            "revision",
            name=op.f("uq_payment_evidence_reviews_evidence_revision"),
        ),
    )
    op.create_index(
        "ix_payment_evidence_reviews_business_evidence_revision",
        "payment_evidence_reviews",
        ["business_id", "evidence_id", "revision"],
    )
    op.execute(
        """
        CREATE FUNCTION prevent_payment_evidence_review_mutation()
        RETURNS trigger AS $$
        BEGIN
            RAISE EXCEPTION 'payment_evidence_reviews rows are append-only';
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER payment_evidence_reviews_append_only
        BEFORE UPDATE OR DELETE ON payment_evidence_reviews
        FOR EACH ROW EXECUTE FUNCTION prevent_payment_evidence_review_mutation()
        """
    )


def downgrade() -> None:
    """Remove human review history and its extraction composite key."""
    op.execute("DROP TRIGGER payment_evidence_reviews_append_only ON payment_evidence_reviews")
    op.execute("DROP FUNCTION prevent_payment_evidence_review_mutation()")
    op.drop_index(
        "ix_payment_evidence_reviews_business_evidence_revision",
        table_name="payment_evidence_reviews",
    )
    op.drop_table("payment_evidence_reviews")
    op.drop_constraint(
        op.f("uq_payment_evidence_extractions_id_evidence_business"),
        "payment_evidence_extractions",
        type_="unique",
    )
