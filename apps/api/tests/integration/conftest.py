"""Opt-in fixtures for tests that require the local PostgreSQL service."""

import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from pydantic import PostgresDsn
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database

_API_ROOT = Path(__file__).parents[2]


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


@pytest.fixture(scope="session")
def migrated_database_url(integration_database_url: str) -> str:
    """Apply the current schema to the configured integration database."""
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", integration_database_url.replace("%", "%%"))
    command.upgrade(config, "head")
    return integration_database_url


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


@pytest.fixture
async def business_session(migrated_database_url: str) -> AsyncIterator[AsyncSession]:
    """Provide a PostgreSQL session rolled back after each business test."""
    settings = Settings(
        environment=Environment.TEST,
        database_url=PostgresDsn(migrated_database_url),
    )
    resources = Database.from_settings(settings)
    async with resources.engine.connect() as connection:
        transaction = await connection.begin()
        session = AsyncSession(bind=connection, expire_on_commit=False)
        try:
            yield session
        finally:
            await session.close()
            if transaction.is_active:
                await transaction.rollback()
    await resources.dispose()
