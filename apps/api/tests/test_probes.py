"""Health and readiness contract tests."""

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError

from recon_api.core.database.dependencies import get_database
from recon_api.modules.platform.presentation.schemas import HealthResponse, ReadinessResponse


def test_health_reports_process_liveness(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert HealthResponse.model_validate(response.json()) == HealthResponse(status="alive")


def test_ready_reports_current_application_readiness(client: TestClient) -> None:
    response = client.get("/ready")

    assert response.status_code == 200
    assert ReadinessResponse.model_validate(response.json()) == ReadinessResponse(
        status="ready", database="available"
    )


def test_ready_reports_database_unavailability(app: FastAPI) -> None:
    class UnavailableDatabase:
        async def ping(self) -> None:
            raise SQLAlchemyError("database unavailable")

    async def get_unavailable_database() -> UnavailableDatabase:
        return UnavailableDatabase()

    app.dependency_overrides[get_database] = get_unavailable_database

    with TestClient(app) as client:
        response = client.get("/ready")

    assert response.status_code == 503
    assert ReadinessResponse.model_validate(response.json()) == ReadinessResponse(
        status="not_ready", database="unavailable"
    )
