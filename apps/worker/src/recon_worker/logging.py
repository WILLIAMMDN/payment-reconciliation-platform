"""Small JSON logging adapter for worker lifecycle and delivery events."""

import json
import logging
from datetime import UTC, datetime
from typing import Any

from recon_worker.config import LogLevel

_EVENT_FIELDS_ATTRIBUTE = "worker_event_fields"


class JsonFormatter(logging.Formatter):
    """Render one compact JSON object per log record."""

    def format(self, record: logging.LogRecord) -> str:
        fields = getattr(record, _EVENT_FIELDS_ATTRIBUTE, {})
        payload = {
            "timestamp": datetime.fromtimestamp(record.created, tz=UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
            **fields,
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, separators=(",", ":"), default=str)


def configure_logging(level: LogLevel) -> None:
    """Configure the process root logger once."""
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=level, handlers=[handler], force=True)


def log_event(
    logger: logging.Logger,
    level: int,
    event: str,
    *,
    exc_info: bool = False,
    **fields: Any,
) -> None:
    """Emit a structured event without putting data into the message string."""
    logger.log(
        level,
        event,
        exc_info=exc_info,
        extra={_EVENT_FIELDS_ATTRIBUTE: fields},
    )
