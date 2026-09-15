"""Persistence mapping between BusinessBranding entities and their SQL record."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.business_branding.domain.entities import BusinessBranding, BusinessLogo
from recon_api.modules.business_branding.domain.enums import AllowedLogoMimeType
from recon_api.modules.business_branding.infrastructure.models import BusinessBrandingRecord


def _to_entity(record: BusinessBrandingRecord) -> BusinessBranding:
    logo = None
    if (
        record.logo_storage_key is not None
        and record.logo_mime_type is not None
        and record.logo_size_bytes is not None
        and record.logo_sha256 is not None
        and record.logo_uploaded_at is not None
    ):
        logo = BusinessLogo(
            storage_key=record.logo_storage_key,
            mime_type=AllowedLogoMimeType(record.logo_mime_type),
            size_bytes=record.logo_size_bytes,
            sha256=record.logo_sha256,
            uploaded_at=record.logo_uploaded_at,
        )
    return BusinessBranding(
        business_id=record.business_id,
        display_name=record.display_name,
        primary_color=record.primary_color,
        secondary_color=record.secondary_color,
        receipt_footer_text=record.receipt_footer_text,
        logo=logo,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


class SqlAlchemyBusinessBrandingRepository:
    """Tenant-scoped persistence for the BusinessBranding aggregate."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, business_id: UUID) -> BusinessBranding | None:
        record = await self._session.get(BusinessBrandingRecord, business_id)
        return _to_entity(record) if record is not None else None

    async def get_for_update(self, business_id: UUID) -> BusinessBrandingRecord | None:
        """Lock the row (if it exists) for an in-progress mutation."""
        record: BusinessBrandingRecord | None = await self._session.scalar(
            select(BusinessBrandingRecord)
            .where(BusinessBrandingRecord.business_id == business_id)
            .with_for_update()
        )
        return record

    async def upsert_settings(
        self,
        *,
        business_id: UUID,
        display_name: str | None,
        primary_color: str | None,
        secondary_color: str | None,
        receipt_footer_text: str | None,
        now: datetime,
    ) -> BusinessBranding:
        record = await self.get_for_update(business_id)
        if record is None:
            record = BusinessBrandingRecord(business_id=business_id, created_at=now)
            self._session.add(record)

        record.display_name = display_name
        record.primary_color = primary_color
        record.secondary_color = secondary_color
        record.receipt_footer_text = receipt_footer_text
        record.updated_at = now
        await self._session.flush()
        return _to_entity(record)

    async def upsert_logo(
        self,
        *,
        business_id: UUID,
        storage_key: str,
        mime_type: AllowedLogoMimeType,
        size_bytes: int,
        sha256: str,
        uploaded_at: datetime,
    ) -> BusinessBranding:
        record = await self.get_for_update(business_id)
        if record is None:
            record = BusinessBrandingRecord(business_id=business_id, created_at=uploaded_at)
            self._session.add(record)

        record.logo_storage_key = storage_key
        record.logo_mime_type = mime_type.value
        record.logo_size_bytes = size_bytes
        record.logo_sha256 = sha256
        record.logo_uploaded_at = uploaded_at
        record.updated_at = uploaded_at
        await self._session.flush()
        return _to_entity(record)
