"""Technical liveness and readiness routes."""

from fastapi import APIRouter

from recon_api.modules.platform.presentation.schemas import HealthResponse, ReadinessResponse

router = APIRouter(tags=["platform"])


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    """Report that the API process is alive."""
    return HealthResponse()


@router.get("/ready", response_model=ReadinessResponse)
async def readiness() -> ReadinessResponse:
    """Report readiness for the dependencies that currently exist."""
    return ReadinessResponse()
