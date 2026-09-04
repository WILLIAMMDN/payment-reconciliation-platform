"""Establish the technical migration baseline without product tables.

Revision ID: 0001_database_foundation
Revises:
Create Date: 2026-09-04
"""

from collections.abc import Sequence

revision: str = "0001_database_foundation"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Record the initial technical baseline through Alembic's version table."""


def downgrade() -> None:
    """Return to the pre-migration technical baseline."""
