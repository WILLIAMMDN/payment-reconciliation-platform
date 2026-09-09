"""WEB-003 Requirement 36: Backend vertical-slice integration smoke test.

Demonstrates against real PostgreSQL and FastAPI:
- Business context resolved
- Shift opened with 100.00
- Sale created for 50.00 and paid in CASH for 50.00
- PAYOUT cash movement created for 20.00
- GET cash-position returns expected_cash = 130.00
- POST cash close with observed 130.00 returns BALANCED
- Shift transitions to CLOSED
- Subsequent mutation attempts on that shift are rejected with 409 shift_not_open.
"""

from collections.abc import AsyncIterator
from uuid import UUID, uuid4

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
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


async def test_web003_vertical_slice_01_smoke_e2e(business_session: AsyncSession) -> None:
    """Requirement 36: Full vertical slice 01 real end-to-end flow."""
    # 1. Setup Business & Operational Context
    user = UserRecord()
    business = BusinessRecord(name="Bodega Smoke Test", currency="PEN")
    business_session.add_all([user, business])
    await business_session.flush()

    membership = MembershipRecord(
        business_id=business.id,
        user_id=user.id,
        role=BusinessRole.OWNER,
    )
    branch = BranchRecord(
        business_id=business.id,
        name="Sucursal Central",
        status="ACTIVE",
    )
    business_session.add_all([membership, branch])
    await business_session.flush()

    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Caja Principal",
        code="CAJA-01",
        status="ACTIVE",
    )
    business_session.add(register)
    await business_session.flush()

    headers_base = {
        "X-Development-User-Id": str(user.id),
        "X-Business-Id": str(business.id),
    }

    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 2. Shift opened with 100.00
        open_shift_res = await client.post(
            "/api/v1/shifts/open",
            headers={**headers_base, "Idempotency-Key": f"open-shift-{uuid4()}"},
            json={
                "register_id": str(register.id),
                "opening_cash": "100.00",
            },
        )
        assert open_shift_res.status_code == 201, open_shift_res.text
        shift_data = open_shift_res.json()
        shift_id = shift_data["id"]
        assert shift_data["status"] == "OPEN"
        assert shift_data["opening_cash"] == "100.00"

        # 3. Sale created for 50.00 and paid in CASH for 50.00
        sale_res = await client.post(
            "/api/v1/sales",
            headers={**headers_base, "Idempotency-Key": f"sale-{uuid4()}"},
            json={
                "branch_id": str(branch.id),
                "register_id": str(register.id),
                "shift_id": shift_id,
                "sale_number": f"V-SMOKE-{uuid4().hex[:6]}",
                "total_amount": "50.00",
                "currency": "PEN",
            },
        )
        assert sale_res.status_code == 201, sale_res.text
        sale_id = sale_res.json()["id"]

        payment_res = await client.post(
            "/api/v1/payments",
            headers={**headers_base, "Idempotency-Key": f"pay-{uuid4()}"},
            json={
                "sale_id": sale_id,
                "method": "CASH",
                "amount": "50.00",
                "currency": "PEN",
            },
        )
        assert payment_res.status_code == 201, payment_res.text

        # 4. Movimiento PAYOUT creado por 20.00
        payout_res = await client.post(
            "/api/v1/cash-movements",
            headers={**headers_base, "Idempotency-Key": f"payout-{uuid4()}"},
            json={
                "shift_id": shift_id,
                "type": "PAYOUT",
                "amount": "20.00",
                "currency": "PEN",
                "reason": "Pago a proveedor menor",
            },
        )
        assert payout_res.status_code == 201, payout_res.text

        # 5. GET cash-position devuelve 130.00
        position_res = await client.get(
            f"/api/v1/shifts/{shift_id}/cash-position",
            headers=headers_base,
        )
        assert position_res.status_code == 200, position_res.text
        pos = position_res.json()
        assert pos["opening_cash"] == "100.00"
        assert pos["cash_payments"] == "50.00"
        assert pos["payout"] == "20.00"
        assert pos["expected_cash"] == "130.00"

        # 6. Intento de close con 130.00 devuelve BALANCED
        close_idempotency_key = f"close-{uuid4()}"
        close_res = await client.post(
            f"/api/v1/shifts/{shift_id}/close",
            headers={**headers_base, "Idempotency-Key": close_idempotency_key},
            json={
                "observed_cash": "130.00",
                "currency": "PEN",
            },
        )
        assert close_res.status_code == 201, close_res.text
        close_data = close_res.json()
        assert close_data["status"] == "BALANCED"
        assert close_data["expected_cash"] == "130.00"
        assert close_data["observed_cash"] == "130.00"
        assert close_data["difference_amount"] == "0.00"

        # Verify GET cash-close returns the same persisted snapshot
        persisted_close_res = await client.get(
            f"/api/v1/shifts/{shift_id}/cash-close",
            headers=headers_base,
        )
        assert persisted_close_res.status_code == 200, persisted_close_res.text
        assert persisted_close_res.json()["id"] == close_data["id"]
        assert persisted_close_res.json()["status"] == "BALANCED"

        # 7. Turno queda en CLOSED
        shift_record = await business_session.get(ShiftRecord, UUID(shift_id))
        assert shift_record is not None
        assert str(shift_record.status) == "CLOSED"
        assert shift_record.closed_at is not None

        # 8. Intento posterior de mutación sobre ese turno es rechazado (409 shift_not_open)
        # Attempt 1: cash movement on closed shift
        blocked_movement = await client.post(
            "/api/v1/cash-movements",
            headers={**headers_base, "Idempotency-Key": f"mov-post-close-{uuid4()}"},
            json={
                "shift_id": shift_id,
                "type": "PAYOUT",
                "amount": "10.00",
                "currency": "PEN",
                "reason": "Post-close attempt",
            },
        )
        assert blocked_movement.status_code == 409, blocked_movement.text
        assert blocked_movement.json()["application_code"] == "shift_not_open"

        # Attempt 2: sale creation on closed shift
        blocked_sale = await client.post(
            "/api/v1/sales",
            headers={**headers_base, "Idempotency-Key": f"sale-post-close-{uuid4()}"},
            json={
                "branch_id": str(branch.id),
                "register_id": str(register.id),
                "shift_id": shift_id,
                "sale_number": f"V-POST-CLOSE-{uuid4().hex[:6]}",
                "total_amount": "25.00",
                "currency": "PEN",
            },
        )
        assert blocked_sale.status_code == 409, blocked_sale.text
        assert blocked_sale.json()["application_code"] == "shift_not_open"
