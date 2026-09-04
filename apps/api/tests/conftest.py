"""Shared API test fixtures."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database


class AvailableDatabase:
    """Deterministic readiness dependency for API contract tests."""

    async def ping(self) -> None:
        return None


async def get_available_database() -> AvailableDatabase:
    return AvailableDatabase()


@pytest.fixture
def settings() -> Settings:
    return Settings(environment=Environment.TEST, application_name="Reconciliation API Test")


@pytest.fixture
def app(settings: Settings) -> FastAPI:
    test_app = create_app(settings)
    test_app.dependency_overrides[get_database] = get_available_database
    return test_app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    test_client = TestClient(app)
    yield test_client
    test_client.close()
