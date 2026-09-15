"""Framework-independent Business Branding entities."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.business_branding.domain.enums import AllowedLogoMimeType


@dataclass(frozen=True, slots=True)
class BusinessLogo:
    """Verified, tenant-scoped logo object reference. Never holds raw bytes."""

    storage_key: str
    mime_type: AllowedLogoMimeType
    size_bytes: int
    sha256: str
    uploaded_at: datetime


@dataclass(frozen=True, slots=True)
class BusinessBranding:
    """The business's self-defined visual identity, independent of the Qadra brand."""

    business_id: UUID
    display_name: str | None
    primary_color: str | None
    secondary_color: str | None
    receipt_footer_text: str | None
    logo: BusinessLogo | None
    created_at: datetime | None
    updated_at: datetime | None

    @classmethod
    def empty(cls, business_id: UUID) -> "BusinessBranding":
        """The default identity before a business has customized anything."""
        return cls(
            business_id=business_id,
            display_name=None,
            primary_color=None,
            secondary_color=None,
            receipt_footer_text=None,
            logo=None,
            created_at=None,
            updated_at=None,
        )
