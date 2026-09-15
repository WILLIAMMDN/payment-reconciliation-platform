"""Command: partially update a business's non-logo branding settings."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from recon_api.core.database.boundary import Database
from recon_api.modules.business_branding.application.audit import record_branding_event
from recon_api.modules.business_branding.application.ports import BrandingStoragePort
from recon_api.modules.business_branding.application.queries import (
    branding_audit_snapshot,
    branding_response,
)
from recon_api.modules.business_branding.domain.value_objects import (
    normalize_display_name,
    normalize_footer_text,
    normalize_hex_color,
)
from recon_api.modules.business_branding.infrastructure.repository import (
    SqlAlchemyBusinessBrandingRepository,
)


@dataclass(frozen=True, slots=True)
class UpdateBusinessBrandingCommand:
    """Fields present in the request are applied; absent fields keep prior values.

    Each field's sentinel-vs-None distinction is resolved by the presentation
    schema before reaching this command: `None` explicitly clears a field.
    """

    business_id: UUID
    actor_user_id: UUID
    request_id: str
    display_name: str | None
    display_name_provided: bool
    primary_color: str | None
    primary_color_provided: bool
    secondary_color: str | None
    secondary_color_provided: bool
    receipt_footer_text: str | None
    receipt_footer_text_provided: bool


class UpdateBusinessBranding:
    """Validate and persist a partial branding settings update in one transaction."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        command: UpdateBusinessBrandingCommand,
        *,
        storage: BrandingStoragePort,
        read_ttl_seconds: int,
    ) -> dict[str, Any]:
        display_name = normalize_display_name(command.display_name)
        primary_color = normalize_hex_color(command.primary_color)
        secondary_color = normalize_hex_color(command.secondary_color)
        receipt_footer_text = normalize_footer_text(command.receipt_footer_text)

        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            repository = SqlAlchemyBusinessBrandingRepository(session)
            existing = await repository.get(command.business_id)
            before = branding_audit_snapshot(existing) if existing is not None else None

            next_display_name = (
                display_name
                if command.display_name_provided
                else (existing.display_name if existing else None)
            )
            next_primary_color = (
                primary_color
                if command.primary_color_provided
                else (existing.primary_color if existing else None)
            )
            next_secondary_color = (
                secondary_color
                if command.secondary_color_provided
                else (existing.secondary_color if existing else None)
            )
            next_footer_text = (
                receipt_footer_text
                if command.receipt_footer_text_provided
                else (existing.receipt_footer_text if existing else None)
            )

            updated = await repository.upsert_settings(
                business_id=command.business_id,
                display_name=next_display_name,
                primary_color=next_primary_color,
                secondary_color=next_secondary_color,
                receipt_footer_text=next_footer_text,
                now=now,
            )
            after = branding_audit_snapshot(updated)

            if before != after:
                record_branding_event(
                    session,
                    business_id=command.business_id,
                    actor_user_id=command.actor_user_id,
                    action="BUSINESS_BRANDING_UPDATED",
                    event_type="business_branding.settings.updated",
                    occurred_at=now,
                    request_id=command.request_id,
                    before=before,
                    after=after,
                )

            logo_url = None
            if updated.logo is not None:
                logo_url = storage.generate_presigned_read_url(
                    storage_key=updated.logo.storage_key,
                    expires_in_seconds=read_ttl_seconds,
                )
            return branding_response(updated, logo_url=logo_url)
