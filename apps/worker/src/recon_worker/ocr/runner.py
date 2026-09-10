"""Long-running evidence consumer loop with graceful shutdown."""

import asyncio
import logging
from contextlib import suppress

from recon_worker.logging import log_event
from recon_worker.ocr.consumer import EvidenceStreamConsumer

logger = logging.getLogger(__name__)


class EvidenceConsumerRunner:
    """Read Redis work until signalled, leaving failed messages pending."""

    def __init__(
        self,
        consumer: EvidenceStreamConsumer,
        *,
        block_ms: int,
        retry_delay_seconds: float,
        max_consecutive_errors: int,
    ) -> None:
        self._consumer = consumer
        self._block_ms = block_ms
        self._retry_delay_seconds = retry_delay_seconds
        self._max_consecutive_errors = max_consecutive_errors

    async def run(self, stop_event: asyncio.Event) -> None:
        consecutive_errors = 0
        while not stop_event.is_set():
            try:
                await self._consumer.consume_once(block_ms=self._block_ms)
            except Exception:
                consecutive_errors += 1
                log_event(
                    logger,
                    logging.ERROR,
                    "evidence_consumer_failed",
                    consecutive_errors=consecutive_errors,
                    exc_info=True,
                )
                if consecutive_errors >= self._max_consecutive_errors:
                    raise RuntimeError("maximum consecutive OCR consumer errors reached") from None
                with suppress(TimeoutError):
                    await asyncio.wait_for(stop_event.wait(), timeout=self._retry_delay_seconds)
            else:
                consecutive_errors = 0
