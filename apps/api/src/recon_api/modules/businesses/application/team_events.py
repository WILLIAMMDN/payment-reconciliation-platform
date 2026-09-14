"""Transactional audit and outbox recording for team lifecycle changes."""

from datetime import datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)


def record_team_event(
    session: AsyncSession,
    *,
    business_id: UUID,
    actor_user_id: UUID | None,
    entity_type: str,
    entity_id: UUID,
    action: str,
    event_type: str,
    occurred_at: datetime,
    request_id: str,
    before: dict[str, object] | None,
    after: dict[str, object],
) -> None:
    """Append matching accountability and integration events without sensitive tokens."""
    payload = {
        "business_id": str(business_id),
        "entity_id": str(entity_id),
        **after,
    }
    session.add_all(
        [
            AuditEventRecord(
                business_id=business_id,
                actor_user_id=actor_user_id,
                actor_type="USER" if actor_user_id is not None else "SYSTEM",
                entity_type=entity_type,
                entity_id=entity_id,
                action=action,
                occurred_at=occurred_at,
                request_id=request_id,
                before_json=before,
                after_json=after,
            ),
            OutboxEventRecord(
                business_id=business_id,
                event_type=event_type,
                aggregate_type=entity_type,
                aggregate_id=entity_id,
                payload=payload,
                occurred_at=occurred_at,
            ),
        ]
    )
