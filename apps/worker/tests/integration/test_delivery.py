"""End-to-end PostgreSQL-to-Redis delivery and retry tests."""

import asyncio
import json
import os
from uuid import uuid4

import pytest
from recon_api.modules.financial_controls.infrastructure.models import OutboxEventRecord
from redis.asyncio import Redis
from sqlalchemy import select

from recon_worker.database import WorkerDatabase
from recon_worker.outbox.dispatcher import OutboxDispatcher
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import RedisStreamPublisher

from .support import clean_database, redis_client, seed_event, settings

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("RUN_WORKER_INTEGRATION_TESTS") != "1",
        reason="set RUN_WORKER_INTEGRATION_TESTS=1 with PostgreSQL and Redis available",
    ),
]


def test_basic_delivery_updates_postgres_after_redis_ack() -> None:
    async def scenario() -> None:
        worker_settings = settings()
        database = WorkerDatabase.from_settings(worker_settings)
        redis = redis_client(worker_settings)
        stream = f"test:worker:delivery:{uuid4()}"
        business_id, event_id = await seed_event(database)
        try:
            dispatcher = OutboxDispatcher(
                database.session_factory,
                OutboxRepository(),
                RedisStreamPublisher(redis, stream),
                batch_size=10,
            )

            result = await dispatcher.dispatch_once()

            messages = await redis.xrange(stream)
            assert result.claimed == 1
            assert result.published == 1
            assert result.failed == 0
            assert len(messages) == 1
            fields = messages[0][1]
            assert fields["event_id"] == str(event_id)
            assert fields["business_id"] == str(business_id)
            assert json.loads(fields["payload_json"]) == {
                "amount": "42.50",
                "currency": "PEN",
            }

            async with database.session_factory() as session:
                record = await session.scalar(
                    select(OutboxEventRecord).where(OutboxEventRecord.id == event_id)
                )
                assert record is not None
                assert record.published_at is not None
                assert record.attempts == 1
        finally:
            await redis.delete(stream)
            await clean_database(database, [business_id])
            await redis.aclose()
            await database.dispose()

    asyncio.run(scenario())


def test_redis_failure_stays_retryable_then_succeeds() -> None:
    async def scenario() -> None:
        worker_settings = settings()
        database = WorkerDatabase.from_settings(worker_settings)
        redis = redis_client(worker_settings)
        unavailable_redis = Redis.from_url(
            "redis://127.0.0.1:1/0",
            decode_responses=True,
            socket_connect_timeout=0.1,
            socket_timeout=0.1,
        )
        stream = f"test:worker:retry:{uuid4()}"
        business_id, event_id = await seed_event(database, event_type="payment.recorded")
        try:
            failing_dispatcher = OutboxDispatcher(
                database.session_factory,
                OutboxRepository(),
                RedisStreamPublisher(unavailable_redis, stream),
                batch_size=10,
            )
            failed_result = await failing_dispatcher.dispatch_once()

            async with database.session_factory() as session:
                failed_record = await session.scalar(
                    select(OutboxEventRecord).where(OutboxEventRecord.id == event_id)
                )
                assert failed_record is not None
                assert failed_record.published_at is None
                assert failed_record.attempts == 1

            successful_dispatcher = OutboxDispatcher(
                database.session_factory,
                OutboxRepository(),
                RedisStreamPublisher(redis, stream),
                batch_size=10,
            )
            successful_result = await successful_dispatcher.dispatch_once()

            assert failed_result.failed == 1
            assert successful_result.published == 1
            assert len(await redis.xrange(stream)) == 1
            async with database.session_factory() as session:
                published_record = await session.scalar(
                    select(OutboxEventRecord).where(OutboxEventRecord.id == event_id)
                )
                assert published_record is not None
                assert published_record.published_at is not None
                assert published_record.attempts == 2
        finally:
            await unavailable_redis.aclose()
            await redis.delete(stream)
            await clean_database(database, [business_id])
            await redis.aclose()
            await database.dispose()

    asyncio.run(scenario())
