"""Request correlation policy tests."""

from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient

from recon_api.core.logging.request_id import get_request_id


def _add_context_probe(app: FastAPI) -> None:
    async def request_context() -> dict[str, str]:
        return {"request_id": get_request_id()}

    app.add_api_route("/test/request-context", request_context)


def test_valid_incoming_request_id_is_reused_and_bound_to_context(
    app: FastAPI,
    client: TestClient,
) -> None:
    _add_context_probe(app)
    incoming_request_id = "client-request-1234"

    response = client.get(
        "/test/request-context",
        headers={"X-Request-ID": incoming_request_id},
    )

    assert response.headers["X-Request-ID"] == incoming_request_id
    assert response.json() == {"request_id": incoming_request_id}


def test_invalid_incoming_request_id_is_replaced_with_opaque_id(
    app: FastAPI,
    client: TestClient,
) -> None:
    _add_context_probe(app)

    response = client.get(
        "/test/request-context",
        headers={"X-Request-ID": "contains spaces and is invalid"},
    )

    generated_request_id = response.headers["X-Request-ID"]
    assert UUID(generated_request_id).hex == generated_request_id
    assert response.json() == {"request_id": generated_request_id}


def test_request_without_incoming_id_receives_generated_id(client: TestClient) -> None:
    response = client.get("/health")

    assert UUID(response.headers["X-Request-ID"]).hex == response.headers["X-Request-ID"]
