"""Command-line interface for one-shot and long-running dispatch."""

import argparse
import asyncio
import logging
import signal
from collections.abc import Callable
from functools import partial

from recon_worker.bootstrap import OcrRuntime, WorkerRuntime
from recon_worker.config import get_settings
from recon_worker.logging import configure_logging, log_event

logger = logging.getLogger(__name__)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="recon-worker")
    subcommands = parser.add_subparsers(dest="command", required=True)
    subcommands.add_parser(
        "dispatch-once",
        help="dispatch at most one outbox batch and exit",
    )
    subcommands.add_parser("run", help="poll and dispatch until SIGINT or SIGTERM")
    subcommands.add_parser(
        "consume-evidence",
        help="consume evidence.uploaded events and run local OCR until shutdown",
    )
    return parser


def _install_signal_handlers(stop_event: asyncio.Event) -> list[Callable[[], None]]:
    def remove_signal_handler(loop: asyncio.AbstractEventLoop, value: signal.Signals) -> None:
        loop.remove_signal_handler(value)

    loop = asyncio.get_running_loop()
    removers: list[Callable[[], None]] = []
    for received_signal in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(received_signal, stop_event.set)
        removers.append(partial(remove_signal_handler, loop, received_signal))
    return removers


async def _run_command(command: str) -> int:
    settings = get_settings()
    configure_logging(settings.log_level)
    stop_event = asyncio.Event()
    remove_signal_handlers: list[Callable[[], None]] = []
    log_event(logger, logging.INFO, "worker_started", command=command)
    runtime: WorkerRuntime | OcrRuntime
    runtime = (
        OcrRuntime.from_settings(settings)
        if command == "consume-evidence"
        else WorkerRuntime.from_settings(settings)
    )
    try:
        if command == "dispatch-once":
            if not isinstance(runtime, WorkerRuntime):
                raise RuntimeError("dispatch-once requires the outbox runtime")
            result = await runtime.dispatcher.dispatch_once()
            return 1 if result.failed else 0

        remove_signal_handlers = _install_signal_handlers(stop_event)
        if isinstance(runtime, OcrRuntime):
            await runtime.runner.run(stop_event)
            return 0
        await runtime.runner.run(stop_event)
        return 0
    finally:
        for remove_handler in remove_signal_handlers:
            remove_handler()
        await runtime.close()
        log_event(logger, logging.INFO, "worker_stopped", command=command)


def main() -> None:
    """Parse arguments, run the async worker, and expose a process exit status."""
    arguments = _parser().parse_args()
    raise SystemExit(asyncio.run(_run_command(arguments.command)))
