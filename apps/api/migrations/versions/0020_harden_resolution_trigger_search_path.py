"""Harden anomaly-resolution trigger function search path.

Revision ID: 0020_harden_resolution_trigger_search_path
Revises: 0019_review_extraction_binding
Create Date: 2026-09-18
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0020_harden_resolution_trigger_search_path"
down_revision: str | Sequence[str] | None = "0019_review_extraction_binding"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Pin the trigger function to a trusted schema search path."""
    op.execute(
        "ALTER FUNCTION public.prevent_reconciliation_anomaly_resolution_mutation() "
        "SET search_path = pg_catalog"
    )


def downgrade() -> None:
    """Restore PostgreSQL's default mutable search path behavior."""
    op.execute(
        "ALTER FUNCTION public.prevent_reconciliation_anomaly_resolution_mutation() "
        "RESET search_path"
    )
