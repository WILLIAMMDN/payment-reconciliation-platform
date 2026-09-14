"""Add invitation lifecycle and active/inactive business memberships.

Revision ID: 0013_team_membership_lifecycle
Revises: 0012_reconciliation_anomalies
Create Date: 2026-09-13
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_team_membership_lifecycle"
down_revision: str | Sequence[str] | None = "0012_reconciliation_anomalies"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Persist authenticated emails, invitations, and non-destructive membership status."""
    op.add_column("users", sa.Column("email", sa.String(length=320), nullable=True))
    op.create_check_constraint(
        op.f("ck_users_email_normalized"),
        "users",
        "email IS NULL OR email = lower(btrim(email))",
    )
    op.create_unique_constraint(op.f("uq_users_email"), "users", ["email"])

    op.add_column(
        "memberships",
        sa.Column("status", sa.String(length=16), server_default="ACTIVE", nullable=False),
    )
    op.add_column(
        "memberships",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.execute("UPDATE memberships SET status = 'ACTIVE' WHERE status IS NULL")
    op.create_check_constraint(
        op.f("ck_memberships_status"),
        "memberships",
        "status IN ('ACTIVE', 'INACTIVE')",
    )

    op.create_table(
        "business_invitations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="PENDING", nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("invited_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("accepted_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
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
            "email = lower(btrim(email)) AND char_length(email) > 3",
            name=op.f("ck_business_invitations_email_normalized"),
        ),
        sa.CheckConstraint(
            "token_hash ~ '^[0-9a-f]{64}$'",
            name=op.f("ck_business_invitations_token_hash_sha256"),
        ),
        sa.CheckConstraint(
            "role IN ('ADMIN', 'WORKER')",
            name=op.f("ck_business_invitations_role"),
        ),
        sa.CheckConstraint(
            "status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')",
            name=op.f("ck_business_invitations_status"),
        ),
        sa.CheckConstraint(
            "expires_at > created_at",
            name=op.f("ck_business_invitations_expiry_after_creation"),
        ),
        sa.CheckConstraint(
            "(status = 'PENDING' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NULL) OR "
            "(status = 'ACCEPTED' AND accepted_by_user_id IS NOT NULL "
            "AND accepted_at IS NOT NULL AND revoked_at IS NULL) OR "
            "(status = 'REVOKED' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NOT NULL) OR "
            "(status = 'EXPIRED' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NULL)",
            name=op.f("ck_business_invitations_lifecycle"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_business_invitations_business_id_businesses"),
        ),
        sa.ForeignKeyConstraint(
            ["invited_by_user_id"],
            ["users.id"],
            name=op.f("fk_business_invitations_invited_by_user_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["accepted_by_user_id"],
            ["users.id"],
            name=op.f("fk_business_invitations_accepted_by_user_id_users"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_business_invitations")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_business_invitations_token_hash")),
    )
    op.create_index(
        "ix_business_invitations_business_status_created",
        "business_invitations",
        ["business_id", "status", "created_at"],
    )
    op.create_index(
        "uq_business_invitations_pending_email",
        "business_invitations",
        ["business_id", "email"],
        unique=True,
        postgresql_where=sa.text("status = 'PENDING'"),
    )

    op.execute(
        """
        CREATE FUNCTION protect_membership_history()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'memberships cannot be physically deleted';
            END IF;
            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.business_id IS DISTINCT FROM OLD.business_id
               OR NEW.user_id IS DISTINCT FROM OLD.user_id
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION 'membership identity cannot be changed';
            END IF;
            IF (OLD.role = 'OWNER' AND
                (NEW.role IS DISTINCT FROM OLD.role
                 OR NEW.status IS DISTINCT FROM OLD.status
                 OR NEW.updated_at IS DISTINCT FROM OLD.updated_at))
               OR (OLD.role <> 'OWNER' AND NEW.role = 'OWNER') THEN
                RAISE EXCEPTION 'OWNER memberships are protected';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER memberships_history_guard
        BEFORE UPDATE OR DELETE ON memberships
        FOR EACH ROW EXECUTE FUNCTION protect_membership_history()
        """
    )


def downgrade() -> None:
    """Remove team lifecycle structures and restore pre-status memberships."""
    op.execute("DROP TRIGGER memberships_history_guard ON memberships")
    op.execute("DROP FUNCTION protect_membership_history()")
    op.drop_index(
        "uq_business_invitations_pending_email",
        table_name="business_invitations",
    )
    op.drop_index(
        "ix_business_invitations_business_status_created",
        table_name="business_invitations",
    )
    op.drop_table("business_invitations")
    op.drop_constraint(op.f("ck_memberships_status"), "memberships", type_="check")
    op.drop_column("memberships", "updated_at")
    op.drop_column("memberships", "status")
    op.drop_constraint(op.f("uq_users_email"), "users", type_="unique")
    op.drop_constraint(op.f("ck_users_email_normalized"), "users", type_="check")
    op.drop_column("users", "email")
