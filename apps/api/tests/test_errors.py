"""HTTP error boundary tests."""

import logging
from http import HTTPStatus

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
    assert application_error_record.levelno == logging.ERROR
    assert application_error_record.__dict__["status_code"] == 500


def test_client_application_error_is_logged_as_info(caplog: pytest.LogCaptureFixture) -> None:
    test_app = FastAPI()
    register_error_handlers(test_app)

    @test_app.get("/test/unauthorized")
    async def fail() -> None:
        raise ApplicationError(
            code="authentication_required",
            message="missing token",
            status_code=HTTPStatus.UNAUTHORIZED,
            public_detail="Authentication is required.",
        )

    with caplog.at_level(logging.INFO), TestClient(test_app) as client:
        response = client.get("/test/unauthorized")

    assert response.status_code == 401
    record = next(record for record in caplog.records if record.getMessage() == "application_error")
    assert record.levelno == logging.INFO
    assert record.__dict__["application_code"] == "authentication_required"
    assert record.__dict__["status_code"] == 401
