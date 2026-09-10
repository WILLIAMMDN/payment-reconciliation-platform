"""Long-running polling loop with bounded consecutive-error handling."""

import asyncio
import logging
from contextlib import suppress

from recon_worker.logging import log_event
from recon_worker.outbox.dispatcher import OutboxDispatcher

logger = logging.getLogger(__name__)


class ConsecutiveDispatchErrorsError(RuntimeError):
    """Raised so the deployment supervisor can restart an unhealthy worker."""


class WorkerRunner:
    """Poll until shutdown while allowing the active batch to commit safely."""

    def __init__(
        self,
        dispatcher: OutboxDispatcher,
        *,
        poll_interval_seconds: float,
        retry_delay_seconds: float,
        max_consecutive_errors: int,
    ) -> None:
        self._dispatcher = dispatcher
        self._poll_interval_seconds = poll_interval_seconds
        self._retry_delay_seconds = retry_delay_seconds
        self._max_consecutive_errors = max_consecutive_errors

    async def run(self, stop_event: asyncio.Event) -> None:
        """Dispatch batches until signalled, finishing the current batch first."""
        consecutive_errors = 0
        while not stop_event.is_set():
            try:
                result = await self._dispatcher.dispatch_once()
            except Exception:
                consecutive_errors += 1
                log_event(
                    logger,
                    logging.ERROR,
                    "batch_dispatch_failed",
                    consecutive_errors=consecutive_errors,
                    exc_info=True,
                )
                if consecutive_errors >= self._max_consecutive_errors:
                    raise ConsecutiveDispatchErrorsError(
                        "maximum consecutive dispatcher errors reached"
                    ) from None
                await self._wait_or_stop(stop_event, self._retry_delay_seconds)
                continue

            if result.failed:
                consecutive_errors += 1
                if consecutive_errors >= self._max_consecutive_errors:
                    raise ConsecutiveDispatchErrorsError(
                        "maximum consecutive publisher errors reached"
                    )
                delay = self._retry_delay_seconds
            else:
                consecutive_errors = 0
                delay = (
                    0
                    if result.claimed == self._dispatcher.batch_size
                    else self._poll_interval_seconds
                )

            if delay:
                await self._wait_or_stop(stop_event, delay)

    @staticmethod
    async def _wait_or_stop(stop_event: asyncio.Event, delay: float) -> None:
        with suppress(TimeoutError):
            await asyncio.wait_for(stop_event.wait(), timeout=delay)
