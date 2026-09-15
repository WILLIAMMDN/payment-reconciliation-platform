"""SQLAlchemy audit persistence."""

from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.financial_controls.infrastructure.models import AuditEventRecord


class SqlAlchemyAuditWriter(AuditWriter):
    """Append audit rows in the mutation's existing database transaction."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def append(self, event: AuditEvent) -> None:
        self._session.add(
            AuditEventRecord(
                business_id=event.business_id,
                actor_user_id=event.actor_user_id,
                actor_type="USER",
                entity_type=event.entity_type,
                entity_id=event.entity_id,
                action=event.action,
                occurred_at=event.occurred_at,
                request_id=event.request_id,
                before_json=event.before,
                after_json=event.after,
            )
        )
        await self._session.flush()
