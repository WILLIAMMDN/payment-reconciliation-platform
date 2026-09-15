"""HTTP contract and RBAC tests for branches and registers APIs."""

from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessRole
from recon_api.modules.businesses.presentation.dependencies import get_business_context
from recon_api.modules.identity_access.domain.entities import CurrentUser


def _context(role: BusinessRole = BusinessRole.OWNER) -> BusinessContext:
    now = datetime.now(UTC)
    user = CurrentUser(id=uuid4())
    business = Business(
        id=uuid4(),
        name="Farmacia Central",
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
@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("POST", "/api/v1/branches", {"name": "Nueva Sede"}),
        ("PATCH", f"/api/v1/branches/{uuid4()}", {"name": "Sede Editada"}),
        ("POST", f"/api/v1/branches/{uuid4()}/activate", {}),
        ("POST", f"/api/v1/branches/{uuid4()}/deactivate", {}),
        ("POST", "/api/v1/registers", {"branch_id": str(uuid4()), "name": "Caja 1", "code": "C1"}),
        ("PATCH", f"/api/v1/registers/{uuid4()}", {"name": "Caja Editada"}),
        ("POST", f"/api/v1/registers/{uuid4()}/activate", {}),
        ("POST", f"/api/v1/registers/{uuid4()}/deactivate", {}),
    ],
)
async def test_worker_denied_from_mutating_branches_and_registers(
    app: FastAPI,
    method: str,
    path: str,
    payload: dict[str, object],
) -> None:
    context = _context(BusinessRole.WORKER)

    async def use_business_context() -> BusinessContext:
        return context

    async def fake_session() -> AsyncGenerator[None, None]:
        yield None

    app.dependency_overrides[get_business_context] = use_business_context
    app.dependency_overrides[get_database_session] = fake_session

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.request(method, path, json=payload)

    assert response.status_code == 403
    assert response.json()["application_code"] == "permission_denied"
