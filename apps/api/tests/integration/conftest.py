"""Opt-in fixtures for tests that require the local PostgreSQL service."""

import os
from collections.abc import AsyncIterator

import pytest
from pydantic import PostgresDsn
from sqlalchemy.engine import make_url

from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database


@pytest.fixture(scope="session")
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture(scope="session")
def integration_database_url() -> str:
    if os.getenv("RUN_DATABASE_INTEGRATION_TESTS") != "1":
        pytest.skip("set RUN_DATABASE_INTEGRATION_TESTS=1 to run PostgreSQL integration tests")
    settings = Settings(environment=Environment.TEST)
    url = make_url(str(settings.database_url))
    if url.get_backend_name() != "postgresql":
        pytest.fail("database integration tests require a PostgreSQL DATABASE_URL")
    return url.render_as_string(hide_password=False)


@pytest.fixture
async def database(integration_database_url: str) -> AsyncIterator[Database]:
    settings = Settings(
        environment=Environment.TEST,
        database_url=PostgresDsn(integration_database_url),
    )
    resources = Database.from_settings(settings)
    try:
        yield resources
    finally:
        await resources.dispose()
