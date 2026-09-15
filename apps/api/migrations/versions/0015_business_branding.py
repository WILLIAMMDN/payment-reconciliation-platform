"""Add business_branding: tenant-owned visual identity, separate from the financial core.

Revision ID: 0015_business_branding
Revises: 0014_guard_search_path
Create Date: 2026-09-14
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_business_branding"
down_revision: str | Sequence[str] | None = "0014_guard_search_path"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_MAX_DISPLAY_NAME_LENGTH = 200
_MAX_FOOTER_TEXT_LENGTH = 240
_MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024


def upgrade() -> None:
    """Create the one-to-one business_branding table."""
    op.create_table(
        "business_branding",
        sa.Column("business_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("display_name", sa.String(length=_MAX_DISPLAY_NAME_LENGTH), nullable=True),
        sa.Column("primary_color", sa.String(length=7), nullable=True),
        sa.Column("secondary_color", sa.String(length=7), nullable=True),
        sa.Column("receipt_footer_text", sa.String(length=_MAX_FOOTER_TEXT_LENGTH), nullable=True),
        sa.Column("logo_storage_key", sa.Text(), nullable=True),
        sa.Column("logo_mime_type", sa.String(length=32), nullable=True),
        sa.Column("logo_size_bytes", sa.Integer(), nullable=True),
        sa.Column("logo_sha256", sa.String(length=64), nullable=True),
        sa.Column("logo_uploaded_at", sa.DateTime(timezone=True), nullable=True),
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
            "display_name IS NULL OR char_length(btrim(display_name)) > 0",
            name=op.f("ck_business_branding_display_name_not_blank"),
        ),
        sa.CheckConstraint(
            f"display_name IS NULL OR char_length(display_name) <= {_MAX_DISPLAY_NAME_LENGTH}",
            name=op.f("ck_business_branding_display_name_length"),
        ),
        sa.CheckConstraint(
            "primary_color IS NULL OR primary_color ~ '^#[0-9A-Fa-f]{6}$'",
            name=op.f("ck_business_branding_primary_color_hex"),
        ),
        sa.CheckConstraint(
            "secondary_color IS NULL OR secondary_color ~ '^#[0-9A-Fa-f]{6}$'",
            name=op.f("ck_business_branding_secondary_color_hex"),
        ),
        sa.CheckConstraint(
            "receipt_footer_text IS NULL OR char_length(btrim(receipt_footer_text)) > 0",
            name=op.f("ck_business_branding_footer_text_not_blank"),
        ),
        sa.CheckConstraint(
            "receipt_footer_text IS NULL OR char_length(receipt_footer_text) "
            f"<= {_MAX_FOOTER_TEXT_LENGTH}",
            name=op.f("ck_business_branding_footer_text_length"),
        ),
        sa.CheckConstraint(
            "logo_mime_type IS NULL OR logo_mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name=op.f("ck_business_branding_logo_mime_type"),
        ),
        sa.CheckConstraint(
            "logo_size_bytes IS NULL OR "
            f"(logo_size_bytes > 0 AND logo_size_bytes <= {_MAX_LOGO_SIZE_BYTES})",
            name=op.f("ck_business_branding_logo_size_bounds"),
        ),
        sa.CheckConstraint(
            "logo_sha256 IS NULL OR logo_sha256 ~ '^[0-9a-f]{64}$'",
            name=op.f("ck_business_branding_logo_sha256_format"),
        ),
        sa.CheckConstraint(
            "(logo_storage_key IS NULL AND logo_mime_type IS NULL "
            "AND logo_size_bytes IS NULL AND logo_sha256 IS NULL "
            "AND logo_uploaded_at IS NULL) OR "
            "(logo_storage_key IS NOT NULL AND logo_mime_type IS NOT NULL "
            "AND logo_size_bytes IS NOT NULL AND logo_sha256 IS NOT NULL "
            "AND logo_uploaded_at IS NOT NULL)",
            name=op.f("ck_business_branding_logo_fields_consistent"),
        ),
        sa.ForeignKeyConstraint(
            ["business_id"],
            ["businesses.id"],
            name=op.f("fk_business_branding_business_id_businesses"),
        ),
        sa.PrimaryKeyConstraint("business_id", name=op.f("pk_business_branding")),
    )


def downgrade() -> None:
    """Drop the business_branding table."""
    op.drop_table("business_branding")
