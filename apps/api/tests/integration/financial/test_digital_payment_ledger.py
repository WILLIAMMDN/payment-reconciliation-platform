"""PostgreSQL integration tests for digital payments (VS02-001)."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.models import PaymentRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class LedgerEnv:
    user: UserRecord
    business: BusinessRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _create_env(
    session: AsyncSession,
    *,
    name: str,
    role: BusinessRole = BusinessRole.OWNER,
) -> LedgerEnv:
    user = UserRecord()
    business = BusinessRecord(name=name, currency="PEN")
    session.add_all([user, business])
    await session.flush()
    session.add(MembershipRecord(business_id=business.id, user_id=user.id, role=role))
    branch = BranchRecord(business_id=business.id, name=f"{name} Branch")
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name=f"{name} Register",
        code=f"REG-{business.id.hex[:8]}",
    )
    session.add(register)
    await session.flush()
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    return LedgerEnv(user, business, branch, register, shift)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


async def _create_sale(
    client: AsyncClient,
    env: LedgerEnv,
    *,
    sale_number: str,
    amount: str = "50.00",
) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "Idempotency-Key": f"sale-{sale_number}-{uuid4().hex}",
    }
    response = await client.post(
        "/api/v1/sales",
        json={
            "branch_id": str(env.branch.id),
            "register_id": str(env.register.id),
            "shift_id": str(env.shift.id),
            "sale_number": sale_number,
            "total_amount": amount,
            "currency": "PEN",
        },
        headers=headers,
    )
    assert response.status_code == 201
    return response.json()  # type: ignore[no-any-return]


@pytest.mark.parametrize("method", ["YAPE", "PLIN", "BANK_TRANSFER"])
async def test_digital_payment_records_and_allocates_successfully(
    business_session: AsyncSession,
    method: str,
) -> None:
    env = await _create_env(business_session, name=f"Digital {method}")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale = await _create_sale(client, env, sale_number=f"V-{method}-001", amount="75.50")

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
            "Idempotency-Key": f"pay-{method}-{uuid4().hex}",
        }
        pay_res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale["id"],
                "method": method,
                "amount": "75.50",
                "currency": "PEN",
            },
            headers=headers,
        )

        assert pay_res.status_code == 201
        body = pay_res.json()
        assert body["method"] == method
        assert body["amount"] == "75.50"
        assert body["currency"] == "PEN"
        assert body["verification_status"] == "RECORDED"
        assert body["duplicate_status"] == "NONE"
        assert body["source"] == "QADRA_SALE"
        assert body["client_capture_id"] is None
        assert body["shift_id"] == str(env.shift.id)
        assert body["allocation"]["sale_id"] == sale["id"]
        assert body["allocation"]["allocated_amount"] == "75.50"

        period_start = body["occurred_at"]
        period_end = (
            datetime.fromisoformat(period_start.replace("Z", "+00:00")) + timedelta(seconds=1)
        ).isoformat()
        summary = await client.get(
            "/api/v1/payments/digital-summary",
            params={"period_start": period_start, "period_end": period_end},
            headers=headers,
        )
        assert summary.status_code == 200
        assert summary.json()["count"] == 1
        assert summary.json()["total_amount"] == "75.50"

        # Verify DB persistence
        payment_id = UUID(body["id"])
        payment_row = await business_session.scalar(
            select(PaymentRecord).where(PaymentRecord.id == payment_id)
        )
        assert payment_row is not None
        assert payment_row.method == method
        assert payment_row.verification_status == "RECORDED"
        assert payment_row.duplicate_status == "NONE"
        assert payment_row.source == "QADRA_SALE"
        assert payment_row.client_capture_id is None

        # Verify Audit and Outbox events
        audit = await business_session.scalar(
            select(AuditEventRecord).where(
                AuditEventRecord.entity_id == payment_id,
                AuditEventRecord.action == "DIGITAL_PAYMENT_RECORDED",
            )
        )
        assert audit is not None

        outbox = await business_session.scalar(
            select(OutboxEventRecord).where(
                OutboxEventRecord.aggregate_id == payment_id,
                OutboxEventRecord.event_type == "DIGITAL_PAYMENT_RECORDED",
            )
        )
        assert outbox is not None


async def test_cash_payment_regression_preserves_vs01_behavior(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Cash Regression")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale = await _create_sale(client, env, sale_number="V-CASH-REG", amount="40.00")

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
            "Idempotency-Key": f"pay-cash-{uuid4().hex}",
        }
        res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale["id"],
                "method": "CASH",
                "amount": "40.00",
                "currency": "PEN",
            },
            headers=headers,
        )
        assert res.status_code == 201
        body = res.json()
        assert body["method"] == "CASH"
        assert body["verification_status"] == "RECORDED"

        audit = await business_session.scalar(
            select(AuditEventRecord).where(
                AuditEventRecord.entity_id == UUID(body["id"]),
                AuditEventRecord.action == "CASH_PAYMENT_RECORDED",
            )
        )
        assert audit is not None


async def test_digital_payment_does_not_alter_expected_cash(
    business_session: AsyncSession,
) -> None:
    """CRITICAL FINANCIAL INVARIANT: Digital payments (YAPE, etc.) must not affect expected cash."""
    env = await _create_env(business_session, name="Cash Position Isolation")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Initial cash position: opening_cash = 100.00, expected_cash = 100.00, cash_payments = 0.00
        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }
        pos_res_before = await client.get(
            f"/api/v1/shifts/{env.shift.id}/cash-position",
            headers=headers,
        )
        assert pos_res_before.status_code == 200
        assert pos_res_before.json()["cash_payments"] == "0.00"
        assert pos_res_before.json()["expected_cash"] == "100.00"

        # Record a YAPE sale and payment of 50.00
        sale = await _create_sale(client, env, sale_number="V-YAPE-POS", amount="50.00")
        pay_res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale["id"],
                "method": "YAPE",
                "amount": "50.00",
                "currency": "PEN",
            },
            headers={**headers, "Idempotency-Key": f"pay-yape-{uuid4().hex}"},
        )
        assert pay_res.status_code == 201

        quick_capture = await client.post(
            "/api/v1/payments/quick-capture",
            json={
                "client_capture_id": str(uuid4()),
                "method": "PLIN",
                "amount": "25.00",
                "currency": "PEN",
                "occurred_at": "2026-09-15T15:30:00Z",
            },
            headers={**headers, "Idempotency-Key": f"quick-plin-{uuid4().hex}"},
        )
        assert quick_capture.status_code == 201
        assert quick_capture.json()["shift_id"] is None

        # Check cash position again: cash_payments must still be 0.00, expected_cash still 100.00!
        pos_res_after = await client.get(
            f"/api/v1/shifts/{env.shift.id}/cash-position",
            headers=headers,
        )
        assert pos_res_after.status_code == 200
        assert pos_res_after.json()["cash_payments"] == "0.00"
        assert pos_res_after.json()["expected_cash"] == "100.00"


async def test_closed_shift_rejects_digital_payment(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Closed Shift Digital")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale = await _create_sale(client, env, sale_number="V-CLOSED-001", amount="30.00")

        # Close shift
        env.shift.status = "CLOSED"
        await business_session.flush()

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
            "Idempotency-Key": f"pay-closed-{uuid4().hex}",
        }
        res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale["id"],
                "method": "PLIN",
                "amount": "30.00",
                "currency": "PEN",
            },
            headers=headers,
        )
        assert res.status_code == 409
        assert res.json()["application_code"] == "shift_not_open"


async def test_digital_payment_idempotency_replay_and_conflict(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Idempotency Digital")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale = await _create_sale(client, env, sale_number="V-IDEMP-001", amount="60.00")
        idem_key = f"key-digital-{uuid4().hex}"

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
            "Idempotency-Key": idem_key,
        }
        req_body = {
            "sale_id": sale["id"],
            "method": "YAPE",
            "amount": "60.00",
            "currency": "PEN",
        }

        # First attempt -> 201 Created
        res1 = await client.post("/api/v1/payments", json=req_body, headers=headers)
        assert res1.status_code == 201
        data1 = res1.json()

        # Identical replay -> same 201 and data
        res2 = await client.post("/api/v1/payments", json=req_body, headers=headers)
        assert res2.status_code == 201
        assert res2.json() == data1

        # Same key with different payload -> 409 Conflict
        res3 = await client.post(
            "/api/v1/payments",
            json={**req_body, "method": "PLIN"},
            headers=headers,
        )
        assert res3.status_code == 409
        assert res3.json()["application_code"] == "idempotency_conflict"


async def test_digital_payment_tenant_isolation(
    business_session: AsyncSession,
) -> None:
    env_a = await _create_env(business_session, name="Tenant A")
    env_b = await _create_env(business_session, name="Tenant B")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale_a = await _create_sale(client, env_a, sale_number="V-TENANT-A", amount="20.00")

        # Tenant B tries to pay Tenant A's sale -> 404
        headers_b = {
            "X-Business-Id": str(env_b.business.id),
            "X-Development-User-Id": str(env_b.user.id),
            "Idempotency-Key": f"key-cross-{uuid4().hex}",
        }
        res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale_a["id"],
                "method": "YAPE",
                "amount": "20.00",
                "currency": "PEN",
            },
            headers=headers_b,
        )
        assert res.status_code == 404
        assert res.json()["application_code"] == "sale_not_found"
