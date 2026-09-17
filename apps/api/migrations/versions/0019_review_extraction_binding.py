"""Repair legacy evidence-review extraction binding drift.

Revision ID: 0019_review_extraction_binding
Revises: 0018_reconciliation_anomaly_resolutions
Create Date: 2026-09-16
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0019_review_extraction_binding"
down_revision: str | Sequence[str] | None = "0018_reconciliation_anomaly_resolutions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Make deployed legacy schemas enforce the model's evidence identity binding."""
    op.execute(
        """
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'fk_payment_evidence_reviews_extraction_business'
                  AND conrelid = 'payment_evidence_reviews'::regclass
            ) THEN
                ALTER TABLE payment_evidence_reviews
                    DROP CONSTRAINT fk_payment_evidence_reviews_extraction_business;
            END IF;

            IF EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'uq_payment_evidence_extractions_id_business_id'
                  AND conrelid = 'payment_evidence_extractions'::regclass
            ) THEN
                ALTER TABLE payment_evidence_extractions
                    DROP CONSTRAINT uq_payment_evidence_extractions_id_business_id;
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'uq_payment_evidence_extractions_id_evidence_business'
                  AND conrelid = 'payment_evidence_extractions'::regclass
            ) THEN
                ALTER TABLE payment_evidence_extractions
                    ADD CONSTRAINT uq_payment_evidence_extractions_id_evidence_business
                    UNIQUE (id, evidence_id, business_id);
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'fk_payment_evidence_reviews_extraction_evidence_business'
                  AND conrelid = 'payment_evidence_reviews'::regclass
            ) THEN
                ALTER TABLE payment_evidence_reviews
                    ADD CONSTRAINT fk_payment_evidence_reviews_extraction_evidence_business
                    FOREIGN KEY (extraction_id, evidence_id, business_id)
                    REFERENCES payment_evidence_extractions (id, evidence_id, business_id);
            END IF;
        END;
        $$
        """
    )


def downgrade() -> None:
    """Preserve the stronger historical binding rather than reintroduce the defect."""
    # The intended 0009 schema already contains this binding. Recreating the
    # accidentally deployed weaker constraints would reopen an integrity gap.
