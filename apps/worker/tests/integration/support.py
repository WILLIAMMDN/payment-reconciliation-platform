"""Real PostgreSQL and Redis helpers for worker integration tests."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

from recon_api.modules.businesses.infrastructure.models import BusinessRecord
from recon_api.modules.financial_controls.infrastructure.models import OutboxEventRecord
from redis.asyncio import Redis
from sqlalchemy import delete

from recon_worker.config import WorkerSettings
from recon_worker.database import WorkerDatabase


def settings() -> WorkerSettings:
    """Resolve integration endpoints from the same environment as production code."""
    return WorkerSettings()


def redis_client(worker_settings: WorkerSettings) -> Redis:
    """Create a decoded Redis client for exact field assertions."""
    return Redis.from_url(str(worker_settings.redis_url), decode_responses=True)


async def seed_event(
    database: WorkerDatabase,
    *,
    event_type: str = "sale.created",
    occurred_at: datetime | None = None,
    payload: dict[str, object] | None = None,
) -> tuple[UUID, UUID]:
    """Insert the minimum valid business and unpublished outbox record."""
    business_id = uuid4()
    event_id = uuid4()
    async with database.session_factory.begin() as session:
        session.add(BusinessRecord(id=business_id, name=f"Worker Test {business_id}"))
        session.add(
            OutboxEventRecord(
                id=event_id,
                business_id=business_id,
                event_type=event_type,
                aggregate_type="sale",
                aggregate_id=uuid4(),
                payload=payload or {"amount": "42.50", "currency": "PEN"},
                occurred_at=occurred_at or datetime.now(UTC),
            )
        )
    return business_id, event_id


async def clean_database(database: WorkerDatabase, business_ids: list[UUID]) -> None:
    """Remove only test-owned rows after assertions."""
    async with database.session_factory.begin() as session:
        await session.execute(
            delete(OutboxEventRecord).where(OutboxEventRecord.business_id.in_(business_ids))
        )
        await session.execute(delete(BusinessRecord).where(BusinessRecord.id.in_(business_ids)))
