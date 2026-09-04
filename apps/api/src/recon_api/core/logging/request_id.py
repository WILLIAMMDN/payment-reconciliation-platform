"""ASGI request correlation middleware and context."""

import re
from contextvars import ContextVar
from uuid import uuid4

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

REQUEST_ID_HEADER = "X-Request-ID"
_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$")
_request_id: ContextVar[str] = ContextVar("request_id", default="-")


def get_request_id() -> str:
    """Return the correlation ID bound to the current execution context."""
    return _request_id.get()


def _is_valid_request_id(candidate: str | None) -> bool:
    return candidate is not None and _REQUEST_ID_PATTERN.fullmatch(candidate) is not None


class RequestIdMiddleware:
    """Accept a safe incoming request ID or create an opaque one."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        incoming_request_id = Headers(scope=scope).get(REQUEST_ID_HEADER)
        request_id = (
            incoming_request_id
            if incoming_request_id is not None and _is_valid_request_id(incoming_request_id)
            else uuid4().hex
        )
        context_token = _request_id.set(request_id)

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[REQUEST_ID_HEADER] = request_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            _request_id.reset(context_token)
