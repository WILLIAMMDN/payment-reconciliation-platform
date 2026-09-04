"""HTTP error boundary tests."""

import asyncio

import httpx2
import pytest
from fastapi import FastAPI

from recon_api.core.errors.exceptions import ApplicationError
from recon_api.core.errors.handlers import application_error_handler, register_error_handlers
from recon_api.core.errors.schemas import ProblemDetail
from recon_api.core.logging.request_id import RequestIdMiddleware

_SENSITIVE_INTERNAL_MESSAGE = "token=must-never-reach-the-client"


async def _request_error() -> httpx2.Response:
    test_app = FastAPI()
    register_error_handlers(test_app)
    test_app.add_middleware(RequestIdMiddleware)

    @test_app.get("/test/error")
    async def fail() -> None:
        raise ApplicationError(
            code="dependency_failure",
            message=_SENSITIVE_INTERNAL_MESSAGE,
        )

    transport = httpx2.ASGITransport(app=test_app)
    async with httpx2.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(
            "/test/error",
            headers={"X-Request-ID": "error-test-1234"},
        )


def test_application_error_is_translated_without_sensitive_detail(
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
) -> None:
    response = asyncio.run(_request_error())
    problem = ProblemDetail.model_validate(response.json())

    assert app.exception_handlers[ApplicationError] is application_error_handler
    assert response.status_code == 500
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.headers["X-Request-ID"] == "error-test-1234"
    assert problem.application_code == "dependency_failure"
    assert problem.request_id == "error-test-1234"
    assert problem.instance == "/test/error"
    assert _SENSITIVE_INTERNAL_MESSAGE not in response.text
    assert _SENSITIVE_INTERNAL_MESSAGE not in caplog.text
    application_error_record = next(
        record for record in caplog.records if record.getMessage() == "application_error"
    )
    assert application_error_record.__dict__["request_id"] == "error-test-1234"
