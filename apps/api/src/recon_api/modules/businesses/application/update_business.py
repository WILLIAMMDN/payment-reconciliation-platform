"""Audited administrative Business update."""

from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.businesses.application.ports import BusinessAdministrationRepository
from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessWorkflowMode
from recon_api.modules.businesses.domain.errors import BusinessNotFoundError


def business_audit_snapshot(business: Business) -> dict[str, object]:
    """Serialize the non-secret Business administration snapshot."""
    return {
        "id": str(business.id),
        "name": business.name,
        "currency": business.currency,
        "timezone": business.timezone,
        "operating_mode": business.operating_mode.value,
        "workflow_mode": business.workflow_mode.value,
        "created_at": business.created_at.isoformat(),
        "updated_at": business.updated_at.isoformat(),
    }


class UpdateBusiness:
    """Change only mutable Business administration fields and audit the result."""

    def __init__(
        self,
        repository: BusinessAdministrationRepository,
        audit_writer: AuditWriter,
    ) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        name: str | None = None,
        timezone: str | None = None,
        operating_mode: BusinessOperatingMode | None = None,
        workflow_mode: BusinessWorkflowMode | None = None,
    ) -> Business:
        current = await self._repository.get_for_update(business_id=business_id)
        if current is None:
            raise BusinessNotFoundError(business_id)

        next_name = current.name if name is None else name.strip()
        if not next_name:
            raise ValueError("Business name cannot be blank.")

        next_timezone = current.timezone if timezone is None else timezone
        try:
            ZoneInfo(next_timezone)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Timezone must be a valid IANA timezone identifier.") from exc

        updated = replace(
            current,
            name=next_name,
            timezone=next_timezone,
            operating_mode=operating_mode or current.operating_mode,
            workflow_mode=workflow_mode or current.workflow_mode,
            updated_at=datetime.now(UTC),
        )
        if updated == current:
            return current

        persisted = await self._repository.update(updated)
        await self._audit_writer.append(
            AuditEvent(
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="Business",
                entity_id=business_id,
                action="BUSINESS_UPDATED",
                occurred_at=persisted.updated_at,
                request_id=request_id,
                before=business_audit_snapshot(current),
                after=business_audit_snapshot(persisted),
            )
        )
        return persisted
