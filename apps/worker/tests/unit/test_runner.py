"""Worker polling-loop lifecycle tests."""

import asyncio
from typing import cast

from recon_worker.outbox.dispatcher import DispatchResult, OutboxDispatcher
from recon_worker.runner import WorkerRunner


class StopDuringBatchDispatcher:
    """Represent a batch that receives shutdown while work is active."""

    batch_size = 1

    def __init__(self, stop_event: asyncio.Event) -> None:
        self._stop_event = stop_event
        self.calls = 0

    async def dispatch_once(self) -> DispatchResult:
        self.calls += 1
        self._stop_event.set()
        await asyncio.sleep(0)
        return DispatchResult(claimed=1, published=1, failed=0)


def test_shutdown_finishes_active_batch_without_starting_another() -> None:
    async def scenario() -> None:
        stop_event = asyncio.Event()
        dispatcher = StopDuringBatchDispatcher(stop_event)
        runner = WorkerRunner(
            cast(OutboxDispatcher, dispatcher),
            poll_interval_seconds=0.01,
            retry_delay_seconds=0.01,
            max_consecutive_errors=2,
        )

        await runner.run(stop_event)

        assert dispatcher.calls == 1

    asyncio.run(scenario())
