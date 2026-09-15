"""Commands: presigned logo upload intent and post-upload finalization."""

import re
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from recon_api.core.database.boundary import Database
from recon_api.modules.business_branding.application.audit import record_branding_event
from recon_api.modules.business_branding.application.ports import BrandingStoragePort
from recon_api.modules.business_branding.application.queries import (
    branding_audit_snapshot,
    branding_response,
)
from recon_api.modules.business_branding.domain.enums import AllowedLogoMimeType
from recon_api.modules.business_branding.domain.errors import (
    InvalidLogoMimeTypeError,
    LogoMimeSpoofedError,
    LogoPayloadTooLargeError,
    LogoVerificationFailedError,
)
from recon_api.modules.business_branding.domain.value_objects import (
    MAX_LOGO_SIZE_BYTES,
    sniff_logo_mime_type,
)
from recon_api.modules.business_branding.infrastructure.repository import (
    SqlAlchemyBusinessBrandingRepository,
)
from recon_api.modules.business_branding.infrastructure.storage import (
    derive_final_logo_storage_key,
    generate_staging_logo_key,
    validate_logo_storage_key,
)

_ALLOWED_MIME_VALUES = {mime.value for mime in AllowedLogoMimeType}


def _validate_declared_mime_and_size(mime_type: str, size_bytes: int) -> None:
    if mime_type not in _ALLOWED_MIME_VALUES:
        raise InvalidLogoMimeTypeError(mime_type)
    if size_bytes <= 0 or size_bytes > MAX_LOGO_SIZE_BYTES:
        raise LogoPayloadTooLargeError(size_bytes, MAX_LOGO_SIZE_BYTES)


class CreateLogoUploadIntent:
    """Generate a presigned upload URL for a business logo, scoped to one tenant."""

    def execute(
        self,
        *,
        business_id: UUID,
        mime_type: str,
        size_bytes: int,
        storage: BrandingStoragePort,
        ttl_seconds: int,
    ) -> dict[str, Any]:
        _validate_declared_mime_and_size(mime_type, size_bytes)

        storage_key = generate_staging_logo_key(business_id)
        now = datetime.now(UTC)
        expires_at = now + timedelta(seconds=ttl_seconds)

        upload_url, required_headers = storage.generate_presigned_upload_url(
            storage_key=storage_key,
            mime_type=mime_type,
            expires_in_seconds=ttl_seconds,
        )

        return {
            "storage_key": storage_key,
            "upload_url": upload_url,
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
            "required_headers": required_headers,
        }


class FinalizeBusinessLogo:
    """Verify the uploaded logo object and persist it as the business's current logo."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        storage_key: str,
        sha256: str,
        mime_type: str,
        size_bytes: int,
        request_id: str,
        storage: BrandingStoragePort,
        read_ttl_seconds: int,
    ) -> dict[str, Any]:
        validate_logo_storage_key(
            storage_key,
            expected_business_id=business_id,
            allowed_categories=("staging",),
        )
        _validate_declared_mime_and_size(mime_type, size_bytes)

        sha256_clean = sha256.lower().strip()
        if len(sha256_clean) != 64 or not re.match(r"^[0-9a-f]{64}$", sha256_clean):
            raise LogoVerificationFailedError("Invalid SHA-256 format.")

        verified = await storage.verify_object_and_compute_sha256(
            storage_key=storage_key,
            expected_size_bytes=size_bytes,
            expected_mime_type=mime_type,
            expected_sha256=sha256_clean,
        )

        # Trust real bytes, not the declared Content-Type: reject a MIME-spoofed upload
        # (e.g. an SVG or executable disguised as `image/png`).
        sniffed = sniff_logo_mime_type(verified.header_bytes)
        if sniffed is None or sniffed.value != mime_type:
            raise LogoMimeSpoofedError

        final_storage_key = derive_final_logo_storage_key(
            storage_key,
            expected_business_id=business_id,
        )
        await storage.promote_staging_object(
            staging_key=storage_key,
            final_key=final_storage_key,
            source_etag=verified.etag,
        )

        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            repository = SqlAlchemyBusinessBrandingRepository(session)
            existing = await repository.get(business_id)
            before = branding_audit_snapshot(existing) if existing is not None else None

            updated = await repository.upsert_logo(
                business_id=business_id,
                storage_key=final_storage_key,
                mime_type=AllowedLogoMimeType(mime_type),
                size_bytes=verified.size_bytes,
                sha256=verified.sha256,
                uploaded_at=now,
            )
            after = branding_audit_snapshot(updated)

            record_branding_event(
                session,
                business_id=business_id,
                actor_user_id=actor_user_id,
                action="BUSINESS_BRANDING_LOGO_UPLOADED",
                event_type="business_branding.logo.uploaded",
                occurred_at=now,
                request_id=request_id,
                before=before,
                after=after,
            )

            logo_url = storage.generate_presigned_read_url(
                storage_key=updated.logo.storage_key,  # type: ignore[union-attr]
                expires_in_seconds=read_ttl_seconds,
            )
            return branding_response(updated, logo_url=logo_url)
