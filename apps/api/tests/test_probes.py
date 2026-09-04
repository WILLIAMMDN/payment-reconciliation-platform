"""Health and readiness contract tests."""

from fastapi.testclient import TestClient

from recon_api.modules.platform.presentation.schemas import HealthResponse, ReadinessResponse


def test_health_reports_process_liveness(client: TestClient) -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert HealthResponse.model_validate(response.json()) == HealthResponse(status="alive")


def test_ready_reports_current_application_readiness(client: TestClient) -> None:
    response = client.get("/ready")

    assert response.status_code == 200
    assert ReadinessResponse.model_validate(response.json()) == ReadinessResponse(status="ready")
