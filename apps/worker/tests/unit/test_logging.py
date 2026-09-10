"""Structured log redaction-boundary tests."""

import json
import logging

from recon_worker.logging import JsonFormatter, log_event


def test_log_event_emits_structured_fields() -> None:
    logger = logging.getLogger("test.worker")
    record: logging.LogRecord | None = None

    class CaptureHandler(logging.Handler):
        def emit(self, emitted: logging.LogRecord) -> None:
            nonlocal record
            record = emitted

    handler = CaptureHandler()
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    try:
        log_event(logger, logging.INFO, "event_published", event_id="event-1", attempt=2)
    finally:
        logger.removeHandler(handler)

    assert record is not None
    payload = json.loads(JsonFormatter().format(record))
    assert payload["event"] == "event_published"
    assert payload["event_id"] == "event-1"
    assert payload["attempt"] == 2
