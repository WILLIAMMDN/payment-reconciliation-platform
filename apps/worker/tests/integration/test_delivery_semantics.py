"""Concurrency and at-least-once delivery integration tests."""

import asyncio
import os
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from recon_worker.database import WorkerDatabase
from recon_worker.outbox.dispatcher import OutboxDispatcher
from recon_worker.outbox.models import OutboxMessage
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import EventPublisher, RedisStreamPublisher

from .support import clean_database, redis_client, seed_event, settings

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("RUN_WORKER_INTEGRATION_TESTS") != "1",
        reason="set RUN_WORKER_INTEGRATION_TESTS=1 with PostgreSQL and Redis available",
    ),
]


class BarrierPublisher:
    """Prove two dispatchers hold disjoint claims before either commits."""

    def __init__(self, delegate: EventPublisher, barrier: asyncio.Barrier) -> None:
        self._delegate = delegate
        self._barrier = barrier
        self.published_event_ids: set[UUID] = set()

    async def publish(self, message: OutboxMessage) -> str:
        first_for_dispatcher = not self.published_event_ids
        self.published_event_ids.add(message.event_id)
        if first_for_dispatcher:
            await self._barrier.wait()
        return await self._delegate.publish(message)


def test_two_dispatchers_claim_disjoint_batches_without_sleep() -> None:
    async def scenario() -> None:
        worker_settings = settings()
        database = WorkerDatabase.from_settings(worker_settings)
        redis = redis_client(worker_settings)
        stream = f"test:worker:concurrency:{uuid4()}"
        business_ids: list[UUID] = []
        event_ids: set[UUID] = set()
        base_time = datetime.now(UTC) - timedelta(minutes=1)
        for offset in range(4):
            business_id, event_id = await seed_event(
                database,
                occurred_at=base_time + timedelta(microseconds=offset),
            )
            business_ids.append(business_id)
            event_ids.add(event_id)

        barrier = asyncio.Barrier(2)
        first_publisher = BarrierPublisher(RedisStreamPublisher(redis, stream), barrier)
        second_publisher = BarrierPublisher(RedisStreamPublisher(redis, stream), barrier)
        first_dispatcher = OutboxDispatcher(
            database.session_factory,
            OutboxRepository(),
            first_publisher,
            batch_size=2,
        )
        second_dispatcher = OutboxDispatcher(
            database.session_factory,
            OutboxRepository(),
            second_publisher,
            batch_size=2,
        )
        try:
            first_result, second_result = await asyncio.wait_for(
                asyncio.gather(
                    first_dispatcher.dispatch_once(),
                    second_dispatcher.dispatch_once(),
                ),
                timeout=10,
            )

            assert first_result.published == 2
            assert second_result.published == 2
            assert first_publisher.published_event_ids.isdisjoint(
                second_publisher.published_event_ids
            )
            assert (
                first_publisher.published_event_ids | second_publisher.published_event_ids
            ) == event_ids
            messages = await redis.xrange(stream)
            assert len(messages) == 4
            assert {UUID(fields["event_id"]) for _, fields in messages} == event_ids
        finally:
            await redis.delete(stream)
            await clean_database(database, business_ids)
            await redis.aclose()
            await database.dispose()

    asyncio.run(scenario())


def test_uncommitted_publish_can_be_retried_with_same_event_id() -> None:
    async def scenario() -> None:
        worker_settings = settings()
        database = WorkerDatabase.from_settings(worker_settings)
        redis = redis_client(worker_settings)
        stream = f"test:worker:at-least-once:{uuid4()}"
        business_id, event_id = await seed_event(database, event_type="cash_close.completed")
        repository = OutboxRepository()
        publisher = RedisStreamPublisher(redis, stream)
        try:
            async with database.session_factory() as session:
                transaction = await session.begin()
                claimed = await repository.claim_unpublished(session, batch_size=1)
                assert len(claimed) == 1
                await publisher.publish(OutboxMessage.from_record(claimed[0]))
                await transaction.rollback()

            dispatcher = OutboxDispatcher(
                database.session_factory,
                repository,
                publisher,
                batch_size=1,
            )
            result = await dispatcher.dispatch_once()

            assert result.published == 1
            messages = await redis.xrange(stream)
            assert len(messages) == 2
            assert [fields["event_id"] for _, fields in messages] == [
                str(event_id),
                str(event_id),
            ]
        finally:
            await redis.delete(stream)
            await clean_database(database, [business_id])
            await redis.aclose()
            await database.dispose()

    asyncio.run(scenario())
