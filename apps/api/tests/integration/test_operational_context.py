"""PostgreSQL and HTTP integration tests for Branch, Register, and Shift operational context."""

from collections.abc import AsyncIterator
from decimal import Decimal

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


async def _create_tenant_environment(
    session: AsyncSession,
    business_name: str = "Bodega Test",
    currency: str = "PEN",
) -> tuple[UserRecord, BusinessRecord, MembershipRecord]:
    user = UserRecord()
    business = BusinessRecord(name=business_name, currency=currency)
    session.add_all([user, business])
    await session.flush()

    membership = MembershipRecord(
        business_id=business.id,
        user_id=user.id,
        role=BusinessRole.OWNER,
    )
    session.add(membership)
    await session.flush()
    return user, business, membership


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_test_session() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_database_session] = use_test_session
    return app


async def test_branch_register_shift_persistence(business_session: AsyncSession) -> None:
    """Verify clean PostgreSQL insertion and reading of operational entities."""
    user, business, _ = await _create_tenant_environment(business_session)

    # 1. Branch
    branch = BranchRecord(
        business_id=business.id,
        name="Sucursal Centro",
        address_text="Jr. Huancavelica 123",
        status="ACTIVE",
    )
    business_session.add(branch)
    await business_session.flush()
    assert branch.id is not None
    assert branch.created_at is not None

    # 2. Register
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Caja 1",
        code="CAJA-01",
        status="ACTIVE",
    )
    business_session.add(register)
    await business_session.flush()
    assert register.id is not None

    # 3. Shift
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("100.00"),
        currency=business.currency,
        status="OPEN",
    )
    business_session.add(shift)
    await business_session.flush()
    assert shift.id is not None
    assert shift.opening_cash == Decimal("100.00")
    assert shift.currency == "PEN"
    assert shift.status == "OPEN"


async def test_db_composite_fk_rejects_cross_business_register(
    business_session: AsyncSession,
) -> None:
    """Database-level composite foreign key prevents registering a branch of another business."""
    _, biz_a, _ = await _create_tenant_environment(business_session, "Biz A")
    _, biz_b, _ = await _create_tenant_environment(business_session, "Biz B")

    branch_b = BranchRecord(business_id=biz_b.id, name="Branch B")
    business_session.add(branch_b)
    await business_session.flush()

    # Attempt to create register in Biz A pointing to Branch B
    bad_register = RegisterRecord(
        business_id=biz_a.id,
        branch_id=branch_b.id,
        name="Caja Invalida",
        code="CAJA-X",
    )
    business_session.add(bad_register)

    with pytest.raises(IntegrityError):
        await business_session.flush()
    await business_session.rollback()


async def test_active_shift_partial_unique_index(business_session: AsyncSession) -> None:
    """Database-level partial unique index prevents two OPEN shifts on the same register."""
    user, business, _ = await _create_tenant_environment(business_session)

    branch = BranchRecord(business_id=business.id, name="Branch")
    business_session.add(branch)
    await business_session.flush()

    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Caja",
        code="C-1",
    )
    business_session.add(register)
    await business_session.flush()

    # First OPEN shift succeeds
    shift1 = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("50.00"),
        currency=business.currency,
        status="OPEN",
    )
    business_session.add(shift1)
    await business_session.flush()

    # Second OPEN shift fails via uq_shifts_active_per_register
    shift2 = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("20.00"),
        currency=business.currency,
        status="OPEN",
    )
    business_session.add(shift2)

    with pytest.raises(IntegrityError):
        await business_session.flush()
    await business_session.rollback()


async def test_operational_endpoints_e2e_and_isolation(business_session: AsyncSession) -> None:
    """Full HTTP API validation for branches, registers, shifts, and cross-tenant isolation."""
    user_a, biz_a, _ = await _create_tenant_environment(business_session, "Biz A")
    user_b, biz_b, _ = await _create_tenant_environment(business_session, "Biz B")

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers_a = {
            "X-Business-Id": str(biz_a.id),
            "X-Development-User-Id": str(user_a.id),
        }
        headers_b = {
            "X-Business-Id": str(biz_b.id),
            "X-Development-User-Id": str(user_b.id),
        }

        # 1. User A creates Branch A
        res_branch = await client.post(
            "/api/v1/branches",
            headers=headers_a,
            json={"name": "Sucursal A", "address_text": "Calle 1"},
        )
        assert res_branch.status_code == 201
        branch_a_id = res_branch.json()["id"]

        # 2. User B cannot see Branch A
        res_list_b = await client.get("/api/v1/branches", headers=headers_b)
        assert res_list_b.status_code == 200
        assert len(res_list_b.json()) == 0

        res_get_b = await client.get(f"/api/v1/branches/{branch_a_id}", headers=headers_b)
        assert res_get_b.status_code == 404

        # 3. User B cannot create Register in Branch A
        res_reg_b = await client.post(
            "/api/v1/registers",
            headers=headers_b,
            json={"branch_id": branch_a_id, "name": "Caja Ilegal", "code": "CAJA-01"},
        )
        assert res_reg_b.status_code == 404

        # 4. User A creates Register A
        res_reg_a = await client.post(
            "/api/v1/registers",
            headers=headers_a,
            json={"branch_id": branch_a_id, "name": "Caja 1", "code": "CAJA-01"},
        )
        assert res_reg_a.status_code == 201
        register_a_id = res_reg_a.json()["id"]

        # 5. User B cannot see Register A
        res_reg_get_b = await client.get(f"/api/v1/registers/{register_a_id}", headers=headers_b)
        assert res_reg_get_b.status_code == 404

        # 6. User B cannot open shift on Register A
        res_shift_b = await client.post(
            "/api/v1/shifts/open",
            headers=headers_b,
            json={"register_id": register_a_id, "opening_cash": "100.00"},
        )
        assert res_shift_b.status_code == 404

        # 7. User A opens shift on Register A
        res_shift_a = await client.post(
            "/api/v1/shifts/open",
            headers=headers_a,
            json={"register_id": register_a_id, "opening_cash": "120.50"},
        )
        assert res_shift_a.status_code == 201
        shift_data = res_shift_a.json()
        assert shift_data["opening_cash"] == "120.50"
        assert shift_data["currency"] == "PEN"
        assert shift_data["status"] == "OPEN"
        shift_a_id = shift_data["id"]

        # 8. User A gets current shift
        res_cur = await client.get(
            f"/api/v1/shifts/current?register_id={register_a_id}",
            headers=headers_a,
        )
        assert res_cur.status_code == 200
        assert res_cur.json()["id"] == shift_a_id
        assert res_cur.json()["currency"] == "PEN"

        # 9. Second open shift on Register A returns 409 Conflict
        res_shift_conflict = await client.post(
            "/api/v1/shifts/open",
            headers=headers_a,
            json={"register_id": register_a_id, "opening_cash": "50.00"},
        )
        assert res_shift_conflict.status_code == 409
        assert res_shift_conflict.json()["application_code"] == "active_shift_already_exists"

        # 10. User B cannot access Shift A
        res_shift_get_b = await client.get(f"/api/v1/shifts/{shift_a_id}", headers=headers_b)
        assert res_shift_get_b.status_code == 404


async def test_shift_currency_snapshot_derivation_from_business(
    business_session: AsyncSession,
) -> None:
    """Verify that Shift.currency derives automatically from Business.currency (PEN and USD)."""
    user_pen, biz_pen, _ = await _create_tenant_environment(
        business_session, "Biz PEN", currency="PEN"
    )
    user_usd, biz_usd, _ = await _create_tenant_environment(
        business_session, "Biz USD", currency="USD"
    )

    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        # Create register for PEN business
        headers_pen = {
            "X-Business-Id": str(biz_pen.id),
            "X-Development-User-Id": str(user_pen.id),
        }
        res_branch_pen = await client.post(
            "/api/v1/branches",
            headers=headers_pen,
            json={"name": "Branch PEN"},
        )
        branch_pen_id = res_branch_pen.json()["id"]
        res_reg_pen = await client.post(
            "/api/v1/registers",
            headers=headers_pen,
            json={"branch_id": branch_pen_id, "name": "Caja PEN", "code": "CAJA-PEN"},
        )
        reg_pen_id = res_reg_pen.json()["id"]

        # Open shift in PEN business
        res_shift_pen = await client.post(
            "/api/v1/shifts/open",
            headers=headers_pen,
            json={"register_id": reg_pen_id, "opening_cash": "100.00"},
        )
        assert res_shift_pen.status_code == 201
        pen_data = res_shift_pen.json()
        assert pen_data["currency"] == "PEN"
        assert pen_data["opening_cash"] == "100.00"

        # Create register for USD business
        headers_usd = {
            "X-Business-Id": str(biz_usd.id),
            "X-Development-User-Id": str(user_usd.id),
        }
        res_branch_usd = await client.post(
            "/api/v1/branches",
            headers=headers_usd,
            json={"name": "Branch USD"},
        )
        branch_usd_id = res_branch_usd.json()["id"]
        res_reg_usd = await client.post(
            "/api/v1/registers",
            headers=headers_usd,
            json={"branch_id": branch_usd_id, "name": "Caja USD", "code": "CAJA-USD"},
        )
        reg_usd_id = res_reg_usd.json()["id"]

        # Open shift in USD business
        res_shift_usd = await client.post(
            "/api/v1/shifts/open",
            headers=headers_usd,
            json={"register_id": reg_usd_id, "opening_cash": "250.50"},
        )
        assert res_shift_usd.status_code == 201
        usd_data = res_shift_usd.json()
        assert usd_data["currency"] == "USD"
        assert usd_data["opening_cash"] == "250.50"


async def test_shift_opening_cash_strict_money_boundary_http(
    business_session: AsyncSession,
) -> None:
    """Verify HTTP acceptance of exact decimal strings and rejection of non-conforming types."""
    user, biz, _ = await _create_tenant_environment(business_session, "Biz Exact")
    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers = {
            "X-Business-Id": str(biz.id),
            "X-Development-User-Id": str(user.id),
        }
        res_branch = await client.post(
            "/api/v1/branches",
            headers=headers,
            json={"name": "Branch 1"},
        )
        branch_id = res_branch.json()["id"]

        # Rejected values: 0, 100, 100.0, 100.25, "100.001", "-1.00", "1e2", "NaN", "Infinity"
        rejected_values = [
            0,
            100,
            100.0,
            100.25,
            "100.001",
            "-1.00",
            "1e2",
            "NaN",
            "Infinity",
        ]
        for idx, val in enumerate(rejected_values):
            res_reg = await client.post(
                "/api/v1/registers",
                headers=headers,
                json={"branch_id": branch_id, "name": f"Caja Bad {idx}", "code": f"C-BAD-{idx}"},
            )
            reg_id = res_reg.json()["id"]

            res_bad = await client.post(
                "/api/v1/shifts/open",
                headers=headers,
                json={"register_id": reg_id, "opening_cash": val},
            )
            assert res_bad.status_code == 422, (
                f"Expected 422 for opening_cash={val!r}, got {res_bad.status_code}"
            )

        # Accepted values: "0.00", "100.00"
        for idx, val in enumerate(["0.00", "100.00"]):
            res_reg = await client.post(
                "/api/v1/registers",
                headers=headers,
                json={"branch_id": branch_id, "name": f"Caja Valid {idx}", "code": f"C-OK-{idx}"},
            )
            reg_id = res_reg.json()["id"]

            res_ok = await client.post(
                "/api/v1/shifts/open",
                headers=headers,
                json={"register_id": reg_id, "opening_cash": val},
            )
            assert res_ok.status_code == 201
            assert res_ok.json()["opening_cash"] == val
            assert res_ok.json()["currency"] == "PEN"
