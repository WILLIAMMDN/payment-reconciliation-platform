"""Business HTTP contract tests independent of PostgreSQL."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
)
from recon_api.modules.businesses.domain.permissions import AuthorizationPolicy
from recon_api.modules.businesses.presentation.dependencies import get_business_context
from recon_api.modules.businesses.presentation.schemas import CurrentBusinessResponse
from recon_api.modules.identity_access.domain.entities import CurrentUser


def _context(role: BusinessRole = BusinessRole.OWNER) -> BusinessContext:
    now = datetime.now(UTC)
    user = CurrentUser(id=uuid4())
    business = Business(
        id=uuid4(),
        name="Botica Central",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.TEAM,
        created_at=now,
        updated_at=now,
    )
    return BusinessContext(
        current_user=user,
        current_business=business,
        membership=Membership(
            id=uuid4(),
            business_id=business.id,
            user_id=user.id,
            role=role,
            created_at=now,
        ),
    )


@pytest.mark.anyio
@pytest.mark.parametrize("role", list(BusinessRole))
async def test_current_business_returns_role_and_canonical_permissions(
    app: FastAPI,
    role: BusinessRole,
) -> None:
    context = _context(role)

    async def use_business_context() -> BusinessContext:
        return context

    app.dependency_overrides[get_business_context] = use_business_context

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/businesses/current")

    assert response.status_code == 200
    body = CurrentBusinessResponse.model_validate(response.json())
    assert body.id == context.current_business.id
    assert body.operating_mode is BusinessOperatingMode.TEAM
    assert body.workflow_mode is BusinessWorkflowMode.FULL
    assert body.role is role
    assert body.permissions == list(AuthorizationPolicy.permissions_for(role))


@pytest.mark.anyio
async def test_update_current_business_denied_for_worker(app: FastAPI) -> None:
    context = _context(BusinessRole.WORKER)

    async def use_business_context() -> BusinessContext:
        return context

    app.dependency_overrides[get_business_context] = use_business_context

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.patch(
            "/api/v1/businesses/current",
            json={"name": "Hacked Name"},
        )

    assert response.status_code == 403
    assert response.json()["application_code"] == "permission_denied"


@pytest.mark.anyio
async def test_update_current_business_forbids_currency_modification(app: FastAPI) -> None:
    context = _context(BusinessRole.OWNER)

    async def use_business_context() -> BusinessContext:
        return context

    async def fake_session() -> AsyncIterator[None]:
        yield None

    app.dependency_overrides[get_business_context] = use_business_context
    app.dependency_overrides[get_database_session] = fake_session

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.patch(
            "/api/v1/businesses/current",
            json={"currency": "USD"},
        )

    assert response.status_code == 422
