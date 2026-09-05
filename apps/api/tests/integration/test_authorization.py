"""Integration tests for RBAC authorization across Branch, Register, and Shift APIs."""

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


async def _create_business_user_with_role(
    session: AsyncSession,
    business: BusinessRecord,
    role: BusinessRole,
) -> UserRecord:
    user = UserRecord()
    session.add(user)
    await session.flush()

    membership = MembershipRecord(
        business_id=business.id,
        user_id=user.id,
        role=role,
    )
    session.add(membership)
    await session.flush()
    return user


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_test_session() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_database_session] = use_test_session
    return app


async def test_worker_denied_from_creating_branch_and_register(
    business_session: AsyncSession,
) -> None:
    """WORKER has valid membership in business but is denied creating branch/register."""
    biz = BusinessRecord(name="Farmacia Central")
    business_session.add(biz)
    await business_session.flush()

    worker = await _create_business_user_with_role(business_session, biz, BusinessRole.WORKER)

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers = {
            "X-Business-Id": str(biz.id),
            "X-Development-User-Id": str(worker.id),
        }

        # 1. Attempt create branch -> 403 permission_denied
        res_branch = await client.post(
            "/api/v1/branches",
            headers=headers,
            json={"name": "Sucursal Norte", "address_text": "Av. Principal 100"},
        )
        assert res_branch.status_code == 403
        data_b = res_branch.json()
        assert data_b["application_code"] == "permission_denied"
        assert data_b["detail"] == "Operation not permitted for the active role."

        # 2. Attempt create register -> 403 permission_denied
        res_reg = await client.post(
            "/api/v1/registers",
            headers=headers,
            json={"branch_id": str(biz.id), "name": "Caja 1", "code": "CAJA-01"},
        )
        assert res_reg.status_code == 403
        data_r = res_reg.json()
        assert data_r["application_code"] == "permission_denied"
        assert data_r["detail"] == "Operation not permitted for the active role."


async def test_admin_and_owner_can_create_branch_and_register(
    business_session: AsyncSession,
) -> None:
    """ADMIN and OWNER can create branches and registers."""
    biz = BusinessRecord(name="Distribuidora Sur")
    business_session.add(biz)
    await business_session.flush()

    owner = await _create_business_user_with_role(business_session, biz, BusinessRole.OWNER)
    admin = await _create_business_user_with_role(business_session, biz, BusinessRole.ADMIN)

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Owner creates branch
        res_b_owner = await client.post(
            "/api/v1/branches",
            headers={"X-Business-Id": str(biz.id), "X-Development-User-Id": str(owner.id)},
            json={"name": "Sucursal Sur", "address_text": "Av. Lima 123"},
        )
        assert res_b_owner.status_code == 201
        branch_id = res_b_owner.json()["id"]

        # Admin creates register on that branch
        res_r_admin = await client.post(
            "/api/v1/registers",
            headers={"X-Business-Id": str(biz.id), "X-Development-User-Id": str(admin.id)},
            json={"branch_id": branch_id, "name": "Caja Admin", "code": "CAJA-ADM"},
        )
        assert res_r_admin.status_code == 201
        assert res_r_admin.json()["code"] == "CAJA-ADM"


async def test_worker_can_view_branch_register_and_open_shift(
    business_session: AsyncSession,
) -> None:
    """WORKER can view branches and registers, open shifts, and view current shift."""
    biz = BusinessRecord(name="Minimarket San Jose")
    business_session.add(biz)
    await business_session.flush()

    branch = BranchRecord(business_id=biz.id, name="Principal")
    business_session.add(branch)
    await business_session.flush()

    register = RegisterRecord(
        business_id=biz.id,
        branch_id=branch.id,
        name="Caja Mostrador",
        code="CAJA-01",
    )
    business_session.add(register)
    await business_session.flush()

    worker = await _create_business_user_with_role(business_session, biz, BusinessRole.WORKER)

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers = {
            "X-Business-Id": str(biz.id),
            "X-Development-User-Id": str(worker.id),
        }

        # 1. Worker can list branches
        res_branches = await client.get("/api/v1/branches", headers=headers)
        assert res_branches.status_code == 200
        assert len(res_branches.json()) == 1

        # 2. Worker can get branch by ID
        res_branch = await client.get(f"/api/v1/branches/{branch.id}", headers=headers)
        assert res_branch.status_code == 200

        # 3. Worker can list registers
        res_registers = await client.get("/api/v1/registers", headers=headers)
        assert res_registers.status_code == 200
        assert len(res_registers.json()) == 1

        # 4. Worker can get register by ID
        res_reg = await client.get(f"/api/v1/registers/{register.id}", headers=headers)
        assert res_reg.status_code == 200

        # 5. Worker can open shift
        res_shift = await client.post(
            "/api/v1/shifts/open",
            headers=headers,
            json={"register_id": str(register.id), "opening_cash": "80.00"},
        )
        assert res_shift.status_code == 201
        shift_id = res_shift.json()["id"]

        # 6. Worker can get current shift
        res_cur = await client.get(
            f"/api/v1/shifts/current?register_id={register.id}",
            headers=headers,
        )
        assert res_cur.status_code == 200
        assert res_cur.json()["id"] == shift_id

        # 7. Worker can get shift by ID
        res_shift_by_id = await client.get(f"/api/v1/shifts/{shift_id}", headers=headers)
        assert res_shift_by_id.status_code == 200
        assert res_shift_by_id.json()["id"] == shift_id


async def test_cross_business_isolation_returns_404_not_403(
    business_session: AsyncSession,
) -> None:
    """When a user with full permissions in Biz B accesses Biz A resources, it returns 404."""
    biz_a = BusinessRecord(name="Biz A")
    biz_b = BusinessRecord(name="Biz B")
    business_session.add_all([biz_a, biz_b])
    await business_session.flush()

    branch_a = BranchRecord(business_id=biz_a.id, name="Branch A")
    business_session.add(branch_a)
    await business_session.flush()

    # User B is OWNER in Biz B
    user_b = await _create_business_user_with_role(business_session, biz_b, BusinessRole.OWNER)

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers_b = {
            "X-Business-Id": str(biz_b.id),
            "X-Development-User-Id": str(user_b.id),
        }

        # Attempt to access Branch A using Biz B context -> 404 Not Found (NOT 403)
        res = await client.get(f"/api/v1/branches/{branch_a.id}", headers=headers_b)
        assert res.status_code == 404
        assert res.json()["application_code"] == "branch_not_found"


async def test_missing_membership_returns_business_access_denied(
    business_session: AsyncSession,
) -> None:
    """When user lacks membership in requested business, 403 business_access_denied is returned."""
    biz = BusinessRecord(name="Biz Solo")
    outsider = UserRecord()
    business_session.add_all([biz, outsider])
    await business_session.flush()

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers = {
            "X-Business-Id": str(biz.id),
            "X-Development-User-Id": str(outsider.id),
        }

        res = await client.get("/api/v1/branches", headers=headers)
        assert res.status_code == 403
        assert res.json()["application_code"] == "business_access_denied"
