"""Composition root for worker infrastructure."""

from dataclasses import dataclass

from redis.asyncio import Redis

from recon_worker.config import WorkerSettings
from recon_worker.database import WorkerDatabase
from recon_worker.outbox.dispatcher import OutboxDispatcher
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import RedisStreamPublisher
from recon_worker.runner import WorkerRunner


@dataclass(slots=True)
class WorkerRuntime:
    """Own composed worker services and their network resources."""

    database: WorkerDatabase
    redis: Redis
    dispatcher: OutboxDispatcher
    runner: WorkerRunner

    @classmethod
    def from_settings(cls, settings: WorkerSettings) -> "WorkerRuntime":
        """Wire PostgreSQL, Redis, repository, dispatcher, and loop."""
        database = WorkerDatabase.from_settings(settings)
        redis = Redis.from_url(str(settings.redis_url), decode_responses=True)
        dispatcher = OutboxDispatcher(
            database.session_factory,
            OutboxRepository(),
            RedisStreamPublisher(redis, settings.redis_stream_name),
            batch_size=settings.batch_size,
        )
        runner = WorkerRunner(
            dispatcher,
            poll_interval_seconds=settings.poll_interval_seconds,
            retry_delay_seconds=settings.retry_delay_seconds,
            max_consecutive_errors=settings.max_consecutive_errors,
        )
        return cls(database=database, redis=redis, dispatcher=dispatcher, runner=runner)

    async def close(self) -> None:
        """Close Redis and PostgreSQL resources even after command failure."""
        await self.redis.aclose()
        await self.database.dispose()
