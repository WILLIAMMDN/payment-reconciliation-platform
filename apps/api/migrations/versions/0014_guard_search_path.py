"""Pin membership guard search path.

Revision ID: 0014_guard_search_path
Revises: 0013_team_membership_lifecycle
Create Date: 2026-09-14
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0014_guard_search_path"
down_revision: str | Sequence[str] | None = "0013_team_membership_lifecycle"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Prevent caller-controlled object resolution in the membership guard."""
    op.execute("ALTER FUNCTION public.protect_membership_history() SET search_path = ''")


def downgrade() -> None:
    """Restore PostgreSQL's default function search path behavior."""
    op.execute("ALTER FUNCTION public.protect_membership_history() RESET search_path")
