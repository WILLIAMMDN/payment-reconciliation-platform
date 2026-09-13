"""Application composition tests."""

import pytest
from fastapi import FastAPI
from pydantic import HttpUrl, ValidationError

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


@pytest.mark.parametrize("environment", [Environment.STAGING, Environment.PRODUCTION])
def test_deployed_environments_require_supabase_project_url(
    environment: Environment,
) -> None:
    with pytest.raises(ValidationError, match="SUPABASE_PROJECT_URL is required"):
        Settings(environment=environment)


def test_deployed_supabase_project_url_requires_https() -> None:
    with pytest.raises(ValidationError, match="SUPABASE_PROJECT_URL must use HTTPS"):
        Settings(
            environment=Environment.PRODUCTION,
            supabase_project_url=HttpUrl("http://test-project.supabase.co"),
        )


def test_deployed_app_composes_supabase_identity_provider() -> None:
    settings = Settings(
        environment=Environment.PRODUCTION,
        supabase_project_url=HttpUrl("https://test-project.supabase.co"),
    )

    app = create_app(settings)

    assert app.state.identity_provider.credential_source.value == "authorization_header"
