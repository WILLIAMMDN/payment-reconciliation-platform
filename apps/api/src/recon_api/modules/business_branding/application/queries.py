"""Read-side access to the active business's branding identity."""

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.business_branding.application.ports import BrandingStoragePort
from recon_api.modules.business_branding.domain.entities import BusinessBranding
from recon_api.modules.business_branding.infrastructure.repository import (
    SqlAlchemyBusinessBrandingRepository,
)


def branding_audit_snapshot(branding: BusinessBranding) -> dict[str, Any]:
    """Metadata-only snapshot safe for an audit event. Never includes logo bytes."""
    return {
        "display_name": branding.display_name,
        "primary_color": branding.primary_color,
        "secondary_color": branding.secondary_color,
        "receipt_footer_text": branding.receipt_footer_text,
        "logo_storage_key": branding.logo.storage_key if branding.logo else None,
        "logo_mime_type": branding.logo.mime_type.value if branding.logo else None,
        "logo_size_bytes": branding.logo.size_bytes if branding.logo else None,
        "logo_sha256": branding.logo.sha256 if branding.logo else None,
    }


def branding_response(branding: BusinessBranding, *, logo_url: str | None) -> dict[str, Any]:
    """Build the canonical BusinessBranding API response, resolving a signed logo URL."""
    logo = None
    if branding.logo is not None:
        logo = {
            "url": logo_url,
            "mime_type": branding.logo.mime_type.value,
            "size_bytes": branding.logo.size_bytes,
            "uploaded_at": branding.logo.uploaded_at.isoformat().replace("+00:00", "Z"),
        }
    return {
        "business_id": str(branding.business_id),
        "display_name": branding.display_name,
        "primary_color": branding.primary_color,
        "secondary_color": branding.secondary_color,
        "receipt_footer_text": branding.receipt_footer_text,
        "logo": logo,
        "created_at": branding.created_at.isoformat().replace("+00:00", "Z")
        if branding.created_at
        else None,
        "updated_at": branding.updated_at.isoformat().replace("+00:00", "Z")
        if branding.updated_at
        else None,
    }


class GetBusinessBranding:
    """Read the active business's branding, defaulting to an empty identity."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        storage: BrandingStoragePort,
        read_ttl_seconds: int,
    ) -> dict[str, Any]:
        repository = SqlAlchemyBusinessBrandingRepository(self._session)
        branding = await repository.get(business_id)
        if branding is None:
            branding = BusinessBranding.empty(business_id)

        logo_url = None
        if branding.logo is not None:
            logo_url = storage.generate_presigned_read_url(
                storage_key=branding.logo.storage_key,
                expires_in_seconds=read_ttl_seconds,
            )
        return branding_response(branding, logo_url=logo_url)
