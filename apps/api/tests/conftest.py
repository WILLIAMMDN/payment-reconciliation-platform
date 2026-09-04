"""Shared API test fixtures."""

import pytest
from fastapi import FastAPI

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings


@pytest.fixture
def settings() -> Settings:
    return Settings(environment=Environment.TEST, application_name="Reconciliation API Test")


@pytest.fixture
def app(settings: Settings) -> FastAPI:
    return create_app(settings)
