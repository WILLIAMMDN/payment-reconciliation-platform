"""Unit tests for CORS middleware configuration."""

from fastapi.testclient import TestClient

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Settings


def test_cors_preflight_allowed_origin() -> None:
    """Preflight OPTIONS request from an allowed origin returns CORS approval headers."""
    app = create_app(Settings())
    client = TestClient(app)

    response = client.options(
        "/api/v1/businesses/current",
        headers={
            "Origin": "http://localhost:4200",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": (
                "X-Business-Id,X-Development-User-Id,X-Development-User-Email"
            ),
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:4200"
    assert response.headers.get("access-control-allow-credentials") == "true"
    assert "x-business-id" in response.headers.get("access-control-allow-headers", "").lower()
    assert (
        "x-development-user-email"
        in response.headers.get("access-control-allow-headers", "").lower()
    )


def test_cors_disallows_unconfigured_origin() -> None:
    """Preflight OPTIONS request from an unconfigured origin is not granted CORS headers."""
    app = create_app(Settings())
    client = TestClient(app)

    response = client.options(
        "/api/v1/businesses/current",
        headers={
            "Origin": "http://malicious-external-site.com",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.headers.get("access-control-allow-origin") is None


def test_cors_simple_get_request_allowed_origin() -> None:
    """Simple GET request from an allowed origin contains Access-Control-Allow-Origin."""
    app = create_app(Settings())
    client = TestClient(app)

    response = client.get(
        "/health",
        headers={"Origin": "http://127.0.0.1:4200"},
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://127.0.0.1:4200"
