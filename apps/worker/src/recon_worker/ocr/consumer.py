"""At-least-once Redis Stream consumer for `evidence.uploaded`."""

import json
import logging
from typing import Any, cast
from uuid import UUID

from recon_api.modules.extraction.application.processor import (
    EvidenceExtractionProcessor,
    EvidenceUploadedJob,
)
from redis.asyncio import Redis
from redis.exceptions import ResponseError

from recon_worker.logging import log_event

logger = logging.getLogger(__name__)


class EvidenceStreamConsumer:
    """Use XGROUP, XREADGROUP, XAUTOCLAIM, and XACK for durable delivery."""

    def __init__(
        self,
        redis: Redis,
        processor: EvidenceExtractionProcessor,
        *,
        stream_name: str,
        group_name: str,
        consumer_name: str,
        batch_size: int,
        reclaim_idle_ms: int,
    ) -> None:
        self._redis = redis
        self._processor = processor
        self._stream_name = stream_name
        self._group_name = group_name
        self._consumer_name = consumer_name
        self._batch_size = batch_size
        self._reclaim_idle_ms = reclaim_idle_ms
        self._group_ready = False

    async def ensure_group(self) -> None:
        """Create the consumer group at the beginning of retained stream history."""
        if self._group_ready:
            return
        try:
            await self._redis.xgroup_create(
                self._stream_name,
                self._group_name,
                id="0-0",
                mkstream=True,
            )
        except ResponseError as error:
            if "BUSYGROUP" not in str(error):
                raise
        self._group_ready = True

    async def consume_once(self, *, block_ms: int | None = None) -> int:
        """Recover stale pending work first, then read new group messages."""
        await self.ensure_group()
        reclaimed = await self._reclaim_pending()
        if reclaimed:
            return await self._handle_messages(reclaimed)
        response = await self._redis.xreadgroup(
            groupname=self._group_name,
            consumername=self._consumer_name,
            streams={self._stream_name: ">"},
            count=self._batch_size,
            block=block_ms,
        )
        messages: list[tuple[str, dict[str, str]]] = []
        for _, entries in cast(list[tuple[str, list[tuple[str, dict[str, str]]]]], response):
            messages.extend(entries)
        return await self._handle_messages(messages)

    async def _reclaim_pending(self) -> list[tuple[str, dict[str, str]]]:
        result: Any = await self._redis.xautoclaim(
            self._stream_name,
            self._group_name,
            self._consumer_name,
            min_idle_time=self._reclaim_idle_ms,
            start_id="0-0",
            count=self._batch_size,
        )
        if not result or len(result) < 2:
            return []
        return cast(list[tuple[str, dict[str, str]]], result[1])

    async def _handle_messages(self, messages: list[tuple[str, dict[str, str]]]) -> int:
        handled = 0
        for message_id, fields in messages:
            if fields.get("event_type") != "evidence.uploaded":
                await self._ack(message_id)
                handled += 1
                continue
            try:
                job = self._parse_job(fields)
            except (KeyError, TypeError, ValueError, json.JSONDecodeError):
                log_event(
                    logger,
                    logging.ERROR,
                    "invalid_evidence_event",
                    redis_message_id=message_id,
                )
                await self._ack(message_id)
                handled += 1
                continue

            outcome = await self._processor.process(job)
            await self._ack(message_id)
            handled += 1
            log_event(
                logger,
                logging.INFO,
                "evidence_event_acknowledged",
                event_id=str(job.event_id),
                evidence_id=str(job.evidence_id),
                result=outcome.value,
                redis_message_id=message_id,
            )
        return handled

    def _parse_job(self, fields: dict[str, str]) -> EvidenceUploadedJob:
        payload_value = json.loads(fields["payload_json"])
        if not isinstance(payload_value, dict):
            raise TypeError("payload_json must be an object")
        business_id = UUID(fields["business_id"])
        aggregate_id = UUID(fields["aggregate_id"])
        payload_business_id = UUID(str(payload_value["business_id"]))
        evidence_id = UUID(str(payload_value["evidence_id"]))
        payment_id = UUID(str(payload_value["payment_id"]))
        if payload_business_id != business_id or aggregate_id != evidence_id:
            raise ValueError("event envelope and payload identifiers disagree")
        return EvidenceUploadedJob(
            event_id=UUID(fields["event_id"]),
            business_id=business_id,
            payment_id=payment_id,
            evidence_id=evidence_id,
        )

    async def _ack(self, message_id: str) -> None:
        await self._redis.xack(self._stream_name, self._group_name, message_id)
