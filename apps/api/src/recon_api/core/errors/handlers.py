"""Translate internal failures into safe HTTP problem responses."""

import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from recon_api.core.errors.exceptions import ApplicationError
from recon_api.core.errors.schemas import ProblemDetail
from recon_api.core.logging.request_id import get_request_id

logger = logging.getLogger(__name__)


def _problem_response(request: Request, *, application_code: str) -> JSONResponse:
    status = HTTPStatus.INTERNAL_SERVER_ERROR
    problem = ProblemDetail(
        type="about:blank",
        title=status.phrase,
        status=status.value,
        detail="An unexpected error occurred.",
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
    logger.error(
        "application_error",
        extra={"application_code": application_code, "error_type": type(exc).__name__},
    )
    return _problem_response(request, application_code=application_code)


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return a stable envelope for unexpected exceptions."""
    logger.error(
        "unhandled_error",
        extra={"application_code": "internal_error", "error_type": type(exc).__name__},
    )
    return _problem_response(request, application_code="internal_error")


def register_error_handlers(app: FastAPI) -> None:
    """Register the boundary between internal and HTTP errors."""
    app.add_exception_handler(ApplicationError, application_error_handler)
    app.add_exception_handler(Exception, unhandled_error_handler)
