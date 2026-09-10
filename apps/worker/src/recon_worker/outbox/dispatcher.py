"""Transactional polling and dispatch orchestration."""

import logging
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from recon_worker.logging import log_event
from recon_worker.outbox.models import OutboxMessage
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import EventPublisher

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class DispatchResult:
    """Batch outcome used by the worker loop and future metrics adapter."""

    claimed: int
    published: int
    failed: int


class OutboxDispatcher:
    """Claim PostgreSQL events and publish them with at-least-once semantics."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        repository: OutboxRepository,
        publisher: EventPublisher,
        *,
        batch_size: int,
    ) -> None:
        self._session_factory = session_factory
        self._repository = repository
        self._publisher = publisher
        self._batch_size = batch_size

    @property
    def batch_size(self) -> int:
        """Expose the configured capacity for loop scheduling."""
        return self._batch_size

    async def dispatch_once(self) -> DispatchResult:
        """Claim, publish, and commit metadata for at most one batch."""
        published = 0
        failed = 0

        async with self._session_factory.begin() as session:
            events = await self._repository.claim_unpublished(
                session,
                batch_size=self._batch_size,
            )
            log_event(logger, logging.INFO, "batch_claimed", count=len(events))

            for event in events:
                message = OutboxMessage.from_record(event)
                attempt = event.attempts + 1
                try:
                    redis_message_id = await self._publisher.publish(message)
                except Exception:
                    failed += 1
                    self._repository.record_failure(event)
                    log_event(
                        logger,
                        logging.ERROR,
                        "event_publish_failed",
                        event_id=str(event.id),
                        event_type=event.event_type,
                        business_id=str(event.business_id),
                        attempt=attempt,
                        result="failed",
                        exc_info=True,
                    )
                else:
                    published += 1
                    self._repository.record_success(event, published_at=datetime.now(UTC))
                    log_event(
                        logger,
                        logging.INFO,
                        "event_published",
                        event_id=str(event.id),
                        event_type=event.event_type,
                        business_id=str(event.business_id),
                        attempt=attempt,
                        result="published",
                        redis_message_id=redis_message_id,
                    )

        return DispatchResult(claimed=len(events), published=published, failed=failed)
