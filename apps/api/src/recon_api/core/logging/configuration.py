"""Minimal JSON logging configuration using the standard library."""

import json
import logging
import sys
from datetime import UTC, datetime
from typing import Any

from recon_api.core.config.settings import LogLevel
from recon_api.core.logging.request_id import get_request_id

_SAFE_EXTRA_FIELDS = ("application_code", "error_type")
_HANDLER_NAME = "recon_api_json"


class RequestContextFilter(logging.Filter):
    """Attach request context to every emitted record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_request_id()
        return True


class JsonFormatter(logging.Formatter):
    """Serialize an intentionally small allowlist of log fields."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
            "request_id": getattr(record, "request_id", "-"),
        }
        for field_name in _SAFE_EXTRA_FIELDS:
            if value := getattr(record, field_name, None):
                payload[field_name] = value
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def configure_logging(log_level: LogLevel) -> None:
    """Configure deterministic structured process logging."""
    handler = logging.StreamHandler(sys.stdout)
    handler.set_name(_HANDLER_NAME)
    handler.addFilter(RequestContextFilter())
    handler.setFormatter(JsonFormatter())

    root_logger = logging.getLogger()
    for existing_handler in root_logger.handlers[:]:
        if existing_handler.name == _HANDLER_NAME:
            root_logger.removeHandler(existing_handler)
    root_logger.addHandler(handler)
    root_logger.setLevel(log_level)
