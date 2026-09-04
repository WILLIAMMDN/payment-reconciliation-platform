"""Technical liveness and readiness routes."""

import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.exc import SQLAlchemyError

from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.platform.presentation.schemas import HealthResponse, ReadinessResponse

router = APIRouter(tags=["platform"])
logger = logging.getLogger(__name__)


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Report that the API process is alive."""
    return HealthResponse()


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    responses={status.HTTP_503_SERVICE_UNAVAILABLE: {"model": ReadinessResponse}},
)
async def readiness(
    response: Response,
    database: Annotated[Database, Depends(get_database)],
) -> ReadinessResponse:
    """Report whether PostgreSQL is reachable and can execute a query."""
    try:
        await database.ping()
    except (OSError, SQLAlchemyError):
        logger.warning("database_readiness_failed")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return ReadinessResponse(status="not_ready", database="unavailable")
    return ReadinessResponse()
