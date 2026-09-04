"""Shared API test fixtures."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings


@pytest.fixture
def settings() -> Settings:
    return Settings(environment=Environment.TEST, application_name="Reconciliation API Test")


@pytest.fixture
def app(settings: Settings) -> FastAPI:
    return create_app(settings)


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    test_client = TestClient(app)
    yield test_client
    test_client.close()
