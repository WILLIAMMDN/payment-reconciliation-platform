"""Transactional audit and outbox recording for business branding changes."""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)


def record_branding_event(
    session: AsyncSession,
    *,
    business_id: UUID,
    actor_user_id: UUID,
    action: str,
    event_type: str,
    occurred_at: datetime,
    request_id: str,
    before: dict[str, Any] | None,
    after: dict[str, Any],
) -> None:
    """Append matching accountability and integration events. Metadata only, never bytes."""
    payload = {"business_id": str(business_id), **after}
    session.add_all(
        [
            AuditEventRecord(
                business_id=business_id,
                actor_user_id=actor_user_id,
                actor_type="USER",
                entity_type="BusinessBranding",
                entity_id=business_id,
                action=action,
                occurred_at=occurred_at,
                request_id=request_id,
                before_json=before,
                after_json=after,
            ),
            OutboxEventRecord(
                business_id=business_id,
                event_type=event_type,
                aggregate_type="BusinessBranding",
                aggregate_id=business_id,
                payload=payload,
                occurred_at=occurred_at,
            ),
        ]
    )
