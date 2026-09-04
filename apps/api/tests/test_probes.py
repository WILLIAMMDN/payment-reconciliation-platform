"""Health and readiness contract tests."""

import asyncio

import httpx2
from fastapi import FastAPI

from recon_api.modules.platform.presentation.schemas import HealthResponse, ReadinessResponse


async def _get(app: FastAPI, path: str) -> httpx2.Response:
    transport = httpx2.ASGITransport(app=app)
    async with httpx2.AsyncClient(transport=transport, base_url="http://test") as client:
        return await client.get(path)


def test_health_reports_process_liveness(app: FastAPI) -> None:
    response = asyncio.run(_get(app, "/health"))

    assert response.status_code == 200
    assert HealthResponse.model_validate(response.json()) == HealthResponse(status="alive")


def test_ready_reports_current_application_readiness(app: FastAPI) -> None:
    response = asyncio.run(_get(app, "/ready"))

    assert response.status_code == 200
    assert ReadinessResponse.model_validate(response.json()) == ReadinessResponse(status="ready")
