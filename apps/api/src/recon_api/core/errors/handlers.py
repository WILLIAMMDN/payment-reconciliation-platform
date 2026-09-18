"""Translate internal failures into safe HTTP problem responses."""

import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.responses import Response

from recon_api.core.errors.exceptions import ApplicationError
from recon_api.core.errors.schemas import ProblemDetail
from recon_api.core.logging.request_id import get_request_id

logger = logging.getLogger(__name__)


def _problem_response(
    request: Request,
    *,
    application_code: str,
    status: HTTPStatus = HTTPStatus.INTERNAL_SERVER_ERROR,
    detail: str = "An unexpected error occurred.",
) -> JSONResponse:
    problem = ProblemDetail(
        type="about:blank",
        title=status.phrase,
        status=status.value,
        detail=detail,
        instance=request.url.path,
        request_id=get_request_id(),
        application_code=application_code,
    )
    return JSONResponse(
        status_code=status.value,
        content=problem.model_dump(),
        media_type="application/problem+json",
    )


async def application_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Handle known internal errors without exposing their messages."""
    application_error = exc if isinstance(exc, ApplicationError) else None
    application_code = application_error.code if application_error else "internal_error"
    status = (
        application_error.status_code if application_error else HTTPStatus.INTERNAL_SERVER_ERROR
    )
    detail = (
        application_error.public_detail if application_error else "An unexpected error occurred."
    )
    log_method = logger.error if status >= HTTPStatus.INTERNAL_SERVER_ERROR else logger.info
    log_method(
        "application_error",
        extra={
            "application_code": application_code,
            "error_type": type(exc).__name__,
            "status_code": status.value,
        },
    )
    return _problem_response(
        request,
        application_code=application_code,
        status=status,
        detail=detail,
    )


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return a stable envelope for unexpected exceptions."""
    logger.error(
        "unhandled_error",
        extra={"application_code": "internal_error", "error_type": type(exc).__name__},
    )
    return _problem_response(request, application_code="internal_error")


async def validation_error_handler(request: Request, exc: Exception) -> Response:
    """Give the required financial retry header its stable problem code."""
    validation_error = exc if isinstance(exc, RequestValidationError) else None
    if validation_error is not None and any(
        error.get("type") == "missing"
        and tuple(error.get("loc", ())) == ("header", "Idempotency-Key")
        for error in validation_error.errors()
    ):
        return _problem_response(
            request,
            application_code="idempotency_key_required",
            status=HTTPStatus.UNPROCESSABLE_ENTITY,
            detail="A non-empty Idempotency-Key header is required.",
        )
    if validation_error is None:
        return _problem_response(request, application_code="internal_error")
    return await request_validation_exception_handler(request, validation_error)


def register_error_handlers(app: FastAPI) -> None:
    """Register the boundary between internal and HTTP errors."""
    app.add_exception_handler(ApplicationError, application_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)
