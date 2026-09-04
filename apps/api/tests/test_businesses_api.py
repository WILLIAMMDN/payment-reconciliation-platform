"""Current business HTTP contract tests independent of PostgreSQL."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.presentation.dependencies import get_current_business
from recon_api.modules.businesses.presentation.schemas import CurrentBusinessResponse


@pytest.mark.anyio
async def test_current_business_endpoint_returns_validated_dependency(app: FastAPI) -> None:
    now = datetime.now(UTC)
    business = Business(
        id=uuid4(),
        name="Botica Central",
        currency="PEN",
        timezone="America/Lima",
        created_at=now,
        updated_at=now,
    )

    async def use_current_business() -> Business:
        return business

    app.dependency_overrides[get_current_business] = use_current_business

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/businesses/current")

    assert response.status_code == 200
    assert CurrentBusinessResponse.model_validate(response.json()).id == business.id
