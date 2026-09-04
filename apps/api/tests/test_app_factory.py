"""Application composition tests."""

from fastapi import FastAPI

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings


def test_app_factory_applies_typed_settings() -> None:
    settings = Settings(
        environment=Environment.TEST,
        application_name="Factory Test API",
        api_prefix="internal/v2/",
        log_level="WARNING",
    )

    app = create_app(settings)

    assert isinstance(app, FastAPI)
    assert app.title == "Factory Test API"
    assert app.docs_url == "/internal/v2/docs"
    assert app.openapi_url == "/internal/v2/openapi.json"
    assert app.state.settings is settings


def test_platform_probes_remain_outside_business_api_prefix() -> None:
    app = create_app(Settings(environment=Environment.TEST, api_prefix="/api/v9"))

    assert str(app.url_path_for("health")) == "/health"
    assert str(app.url_path_for("readiness")) == "/ready"
