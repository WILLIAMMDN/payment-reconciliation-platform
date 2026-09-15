"""SQLAlchemy persistence model owned by the business_branding module."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.business_branding.domain.value_objects import (
    MAX_DISPLAY_NAME_LENGTH,
    MAX_FOOTER_TEXT_LENGTH,
    MAX_LOGO_SIZE_BYTES,
)


class BusinessBrandingRecord(Base):
    """One row per business: its self-defined visual identity for documents.

    `business_id` is the primary key because this is a strict one-to-one
    extension of a Business, not an independently identified entity.
    """

    __tablename__ = "business_branding"
    __table_args__ = (
        CheckConstraint(
            "display_name IS NULL OR char_length(btrim(display_name)) > 0",
            name="ck_business_branding_display_name_not_blank",
        ),
        CheckConstraint(
            f"display_name IS NULL OR char_length(display_name) <= {MAX_DISPLAY_NAME_LENGTH}",
            name="ck_business_branding_display_name_length",
        ),
        CheckConstraint(
            "primary_color IS NULL OR primary_color ~ '^#[0-9A-Fa-f]{6}$'",
            name="ck_business_branding_primary_color_hex",
        ),
        CheckConstraint(
            "secondary_color IS NULL OR secondary_color ~ '^#[0-9A-Fa-f]{6}$'",
            name="ck_business_branding_secondary_color_hex",
        ),
        CheckConstraint(
            "receipt_footer_text IS NULL OR char_length(btrim(receipt_footer_text)) > 0",
            name="ck_business_branding_footer_text_not_blank",
        ),
        CheckConstraint(
            f"receipt_footer_text IS NULL OR char_length(receipt_footer_text) "
            f"<= {MAX_FOOTER_TEXT_LENGTH}",
            name="ck_business_branding_footer_text_length",
        ),
        CheckConstraint(
            "logo_mime_type IS NULL OR logo_mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_business_branding_logo_mime_type",
        ),
        CheckConstraint(
            f"logo_size_bytes IS NULL OR "
            f"(logo_size_bytes > 0 AND logo_size_bytes <= {MAX_LOGO_SIZE_BYTES})",
            name="ck_business_branding_logo_size_bounds",
        ),
        CheckConstraint(
            "logo_sha256 IS NULL OR logo_sha256 ~ '^[0-9a-f]{64}$'",
            name="ck_business_branding_logo_sha256_format",
        ),
        CheckConstraint(
            "(logo_storage_key IS NULL AND logo_mime_type IS NULL "
            "AND logo_size_bytes IS NULL AND logo_sha256 IS NULL "
            "AND logo_uploaded_at IS NULL) OR "
            "(logo_storage_key IS NOT NULL AND logo_mime_type IS NOT NULL "
            "AND logo_size_bytes IS NOT NULL AND logo_sha256 IS NOT NULL "
            "AND logo_uploaded_at IS NOT NULL)",
            name="ck_business_branding_logo_fields_consistent",
        ),
    )

    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), primary_key=True
    )
    display_name: Mapped[str | None] = mapped_column(String(MAX_DISPLAY_NAME_LENGTH), nullable=True)
    primary_color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    secondary_color: Mapped[str | None] = mapped_column(String(7), nullable=True)
    receipt_footer_text: Mapped[str | None] = mapped_column(
        String(MAX_FOOTER_TEXT_LENGTH), nullable=True
    )
    logo_storage_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    logo_mime_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    logo_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    logo_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    logo_uploaded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
