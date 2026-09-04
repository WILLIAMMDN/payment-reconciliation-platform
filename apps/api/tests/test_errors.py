"""HTTP error boundary tests."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from recon_api.core.errors.exceptions import ApplicationError
from recon_api.core.errors.handlers import application_error_handler, register_error_handlers
from recon_api.core.errors.schemas import ProblemDetail
from recon_api.core.logging.request_id import RequestIdMiddleware

_SENSITIVE_INTERNAL_MESSAGE = "token=must-never-reach-the-client"


def test_application_error_is_translated_without_sensitive_detail(
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
) -> None:
    test_app = FastAPI()
    register_error_handlers(test_app)
    test_app.add_middleware(RequestIdMiddleware)

    @test_app.get("/test/error")
    async def fail() -> None:
        raise ApplicationError(
            code="dependency_failure",
            message=_SENSITIVE_INTERNAL_MESSAGE,
        )

    client = TestClient(test_app)
    response = client.get(
        "/test/error",
        headers={"X-Request-ID": "error-test-1234"},
    )
    client.close()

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
