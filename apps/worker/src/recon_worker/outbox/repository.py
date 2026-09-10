"""PostgreSQL transactional-outbox persistence operations."""

from datetime import datetime

from recon_api.modules.financial_controls.infrastructure.models import OutboxEventRecord
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


class OutboxRepository:
    """Claim and update existing outbox rows inside a caller-owned transaction."""

    async def claim_unpublished(
        self,
        session: AsyncSession,
        *,
        batch_size: int,
    ) -> list[OutboxEventRecord]:
        """Lock one oldest-first batch while skipping rows claimed elsewhere."""
        statement = (
            select(OutboxEventRecord)
            .where(OutboxEventRecord.published_at.is_(None))
            .order_by(OutboxEventRecord.occurred_at, OutboxEventRecord.id)
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
        result = await session.scalars(statement)
        return list(result.all())

    def record_success(self, event: OutboxEventRecord, *, published_at: datetime) -> int:
        """Record one acknowledged publication and return the new attempt number."""
        event.attempts += 1
        event.published_at = published_at
        return event.attempts

    def record_failure(self, event: OutboxEventRecord) -> int:
        """Record one failed publication while leaving the event retryable."""
        event.attempts += 1
        return event.attempts
