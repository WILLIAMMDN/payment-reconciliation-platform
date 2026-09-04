"""Request correlation policy tests."""

import asyncio
from uuid import UUID

import httpx2
from fastapi import FastAPI

from recon_api.core.logging.request_id import get_request_id


def _add_context_probe(app: FastAPI) -> None:
    async def request_context() -> dict[str, str]:
        return {"request_id": get_request_id()}

    app.add_api_route("/test/request-context", request_context)


async def _get(
    app: FastAPI,
    path: str,
    *,
    headers: dict[str, str] | None = None,
) -> httpx2.Response:
    transport = httpx2.ASGITransport(app=app)
    async with httpx2.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path, headers=headers)


def test_valid_incoming_request_id_is_reused_and_bound_to_context(app: FastAPI) -> None:
    _add_context_probe(app)
    incoming_request_id = "client-request-1234"

    response = asyncio.run(
        _get(
            app,
            "/test/request-context",
            headers={"X-Request-ID": incoming_request_id},
        )
    )

    assert response.headers["X-Request-ID"] == incoming_request_id
    assert response.json() == {"request_id": incoming_request_id}


def test_invalid_incoming_request_id_is_replaced_with_opaque_id(app: FastAPI) -> None:
    _add_context_probe(app)

    response = asyncio.run(
        _get(
            app,
            "/test/request-context",
            headers={"X-Request-ID": "contains spaces and is invalid"},
        )
    )

    generated_request_id = response.headers["X-Request-ID"]
    assert UUID(generated_request_id).hex == generated_request_id
    assert response.json() == {"request_id": generated_request_id}


def test_request_without_incoming_id_receives_generated_id(app: FastAPI) -> None:
    response = asyncio.run(_get(app, "/health"))

    assert UUID(response.headers["X-Request-ID"]).hex == response.headers["X-Request-ID"]
