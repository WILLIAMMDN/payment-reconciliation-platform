"""PostgreSQL integration tests for the FIN-001 cash Sale ledger."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.cash_movements.infrastructure.models import CashMovementRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.models import PaymentAllocationRecord, PaymentRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class LedgerEnvironment:
    user: UserRecord
    business: BusinessRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _environment(
    session: AsyncSession,
    *,
    name: str,
    role: BusinessRole = BusinessRole.OWNER,
    opened_by: UserRecord | None = None,
) -> LedgerEnvironment:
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
        opened_by_user_id=(opened_by or user).id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    return LedgerEnvironment(user, business, branch, register, shift)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(env: LedgerEnvironment, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "X-Request-Id": f"request-{env.business.id.hex[:12]}",
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _sale_payload(env: LedgerEnvironment, number: str = "V-000001") -> dict[str, str]:
    return {
        "branch_id": str(env.branch.id),
        "register_id": str(env.register.id),
        "shift_id": str(env.shift.id),
        "sale_number": number,
        "total_amount": "150.50",
        "currency": "PEN",
    }


async def test_cash_sale_payment_movement_reversal_and_replays(
    business_session: AsyncSession,
) -> None:
    env = await _environment(business_session, name="FIN E2E")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        missing_key = await client.post(
            "/api/v1/sales", headers=_headers(env), json=_sale_payload(env)
        )
        assert missing_key.status_code == 422
        assert missing_key.json()["application_code"] == "idempotency_key_required"

        sale = await client.post(
            "/api/v1/sales", headers=_headers(env, "sale-1"), json=_sale_payload(env)
        )
        assert sale.status_code == 201
        sale_body = sale.json()
        assert sale_body["total_amount"] == "150.50"
        assert sale_body["status"] == "RECORDED"
        assert sale_body["created_by_user_id"] == str(env.user.id)

        sale_replay = await client.post(
            "/api/v1/sales", headers=_headers(env, "sale-1"), json=_sale_payload(env)
        )
        assert sale_replay.status_code == 201
        assert sale_replay.json() == sale_body

        sale_read = await client.get(f"/api/v1/sales/{sale_body['id']}", headers=_headers(env))
        assert sale_read.status_code == 200
        assert sale_read.json() == sale_body

        mismatch = await client.post(
            "/api/v1/payments",
            headers=_headers(env, "payment-mismatch"),
            json={
                "sale_id": sale_body["id"],
                "method": "CASH",
                "amount": "150.49",
                "currency": "PEN",
            },
        )
        assert mismatch.status_code == 409
        assert mismatch.json()["application_code"] == "payment_amount_mismatch"

        payment = await client.post(
            "/api/v1/payments",
            headers=_headers(env, "payment-1"),
            json={
                "sale_id": sale_body["id"],
                "method": "CASH",
                "amount": "150.50",
                "currency": "PEN",
            },
        )
        assert payment.status_code == 201
        payment_body = payment.json()
        assert payment_body["verification_status"] == "RECORDED"
        assert payment_body["shift_id"] == str(env.shift.id)
        assert payment_body["allocation"]["allocated_amount"] == "150.50"
        assert payment_body["allocation"]["sale_id"] == sale_body["id"]
        assert payment_body["source"] == "QADRA_SALE"
        assert payment_body["client_capture_id"] is None

        payment_replay = await client.post(
            "/api/v1/payments",
            headers=_headers(env, "payment-1"),
            json={
                "sale_id": sale_body["id"],
                "method": "CASH",
                "amount": "150.50",
                "currency": "PEN",
            },
        )
        assert payment_replay.status_code == 201
        assert payment_replay.json() == payment_body

        second_payment = await client.post(
            "/api/v1/payments",
            headers=_headers(env, "payment-2"),
            json={
                "sale_id": sale_body["id"],
                "method": "CASH",
                "amount": "150.50",
                "currency": "PEN",
            },
        )
        assert second_payment.status_code == 409
        assert second_payment.json()["application_code"] == "sale_already_allocated"

        movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(env, "movement-1"),
            json={
                "shift_id": str(env.shift.id),
                "type": "PAYOUT",
                "amount": "20.00",
                "currency": "PEN",
                "reason": "Office supplies",
            },
        )
        assert movement.status_code == 201
        movement_body = movement.json()
        assert movement_body["type"] == "PAYOUT"
        assert movement_body["reverses_cash_movement_id"] is None

        reversal = await client.post(
            f"/api/v1/cash-movements/{movement_body['id']}/reverse",
            headers=_headers(env, "reversal-1"),
            json={"reason": "Entry mistake"},
        )
        assert reversal.status_code == 201
        reversal_body = reversal.json()
        assert reversal_body["type"] == "REVERSAL"
        assert reversal_body["amount"] == movement_body["amount"]
        assert reversal_body["currency"] == movement_body["currency"]
        assert reversal_body["shift_id"] == movement_body["shift_id"]
        assert reversal_body["reverses_cash_movement_id"] == movement_body["id"]

        reversal_replay = await client.post(
            f"/api/v1/cash-movements/{movement_body['id']}/reverse",
            headers=_headers(env, "reversal-1"),
            json={"reason": "Entry mistake"},
        )
        assert reversal_replay.status_code == 201
        assert reversal_replay.json() == reversal_body

        duplicate_reversal = await client.post(
            f"/api/v1/cash-movements/{movement_body['id']}/reverse",
            headers=_headers(env, "reversal-2"),
            json={"reason": "Another attempt"},
        )
        assert duplicate_reversal.status_code == 409
        assert duplicate_reversal.json()["application_code"] == ("cash_movement_not_reversible")

        cross_command_key = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(env, "sale-1"),
            json={
                "shift_id": str(env.shift.id),
                "type": "CASH_IN",
                "amount": "1.00",
                "currency": "PEN",
                "reason": "Float top-up",
            },
        )
        assert cross_command_key.status_code == 409
        assert cross_command_key.json()["application_code"] == "idempotency_conflict"

    business_id = env.business.id
    counted_models = (
        (SaleRecord, 1),
        (PaymentRecord, 1),
        (PaymentAllocationRecord, 1),
        (CashMovementRecord, 2),
        (AuditEventRecord, 4),
        (OutboxEventRecord, 4),
        (IdempotencyKeyRecord, 4),
    )
    for model, expected_count in counted_models:
        count = await business_session.scalar(
            select(func.count()).select_from(model).where(model.business_id == business_id)
        )
        assert count == expected_count


async def test_validation_closed_shift_and_duplicate_sale_number(
    business_session: AsyncSession,
) -> None:
    env = await _environment(business_session, name="FIN Validation")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        numeric_money = await client.post(
            "/api/v1/sales",
            headers=_headers(env, "numeric-money"),
            json={**_sale_payload(env), "total_amount": 150.50},
        )
        assert numeric_money.status_code == 422

        zero_sale = await client.post(
            "/api/v1/sales",
            headers=_headers(env, "zero-sale"),
            json={**_sale_payload(env), "total_amount": "0.00"},
        )
        assert zero_sale.status_code == 422
        assert zero_sale.json()["application_code"] == "invalid_money"

        currency = await client.post(
            "/api/v1/sales",
            headers=_headers(env, "currency"),
            json={**_sale_payload(env), "currency": "USD"},
        )
        assert currency.status_code == 409
        assert currency.json()["application_code"] == "currency_mismatch"

        first = await client.post(
            "/api/v1/sales", headers=_headers(env, "dup-1"), json=_sale_payload(env)
        )
        assert first.status_code == 201
        duplicate = await client.post(
            "/api/v1/sales", headers=_headers(env, "dup-2"), json=_sale_payload(env)
        )
        assert duplicate.status_code == 409
        assert duplicate.json()["application_code"] == "sale_number_conflict"

        movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(env, "pre-close-movement"),
            json={
                "shift_id": str(env.shift.id),
                "type": "PAYOUT",
                "amount": "5.00",
                "currency": "PEN",
                "reason": "Supplies",
            },
        )
        assert movement.status_code == 201

        env.shift.status = "CLOSED"
        await business_session.flush()
        closed_sale = await client.post(
            "/api/v1/sales",
            headers=_headers(env, "closed-sale"),
            json=_sale_payload(env, "V-CLOSED"),
        )
        assert closed_sale.status_code == 409
        assert closed_sale.json()["application_code"] == "shift_not_open"
        closed_payment = await client.post(
            "/api/v1/payments",
            headers=_headers(env, "closed-payment"),
            json={
                "sale_id": first.json()["id"],
                "method": "CASH",
                "amount": "150.50",
                "currency": "PEN",
            },
        )
        assert closed_payment.status_code == 409
        assert closed_payment.json()["application_code"] == "shift_not_open"
        closed_movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(env, "closed-movement"),
            json={
                "shift_id": str(env.shift.id),
                "type": "CASH_DROP",
                "amount": "5.00",
                "currency": "PEN",
                "reason": "Safe drop",
            },
        )
        assert closed_movement.status_code == 409
        assert closed_movement.json()["application_code"] == "shift_not_open"
        closed_reversal = await client.post(
            f"/api/v1/cash-movements/{movement.json()['id']}/reverse",
            headers=_headers(env, "closed-reversal"),
            json={"reason": "Too late"},
        )
        assert closed_reversal.status_code == 409
        assert closed_reversal.json()["application_code"] == "cash_movement_not_reversible"


async def test_tenant_isolation_and_worker_authorization(
    business_session: AsyncSession,
) -> None:
    owner = await _environment(business_session, name="FIN Owner")
    other_owner = await _environment(business_session, name="FIN Other Owner")
    worker = await _environment(business_session, name="FIN Worker", role=BusinessRole.WORKER)
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale = await client.post(
            "/api/v1/sales", headers=_headers(owner, "owner-sale"), json=_sale_payload(owner)
        )
        assert sale.status_code == 201

        hidden_read_for_other_business = await client.get(
            f"/api/v1/sales/{sale.json()['id']}", headers=_headers(other_owner)
        )
        assert hidden_read_for_other_business.status_code == 404
        assert hidden_read_for_other_business.json()["application_code"] == "sale_not_found"

        worker_cross_tenant_read = await client.get(
            f"/api/v1/sales/{sale.json()['id']}", headers=_headers(worker)
        )
        assert worker_cross_tenant_read.status_code == 404
        assert worker_cross_tenant_read.json()["application_code"] == "sale_not_found"

        hidden_payment = await client.post(
            "/api/v1/payments",
            headers=_headers(worker, "hidden-payment"),
            json={
                "sale_id": sale.json()["id"],
                "method": "CASH",
                "amount": "150.50",
                "currency": "PEN",
            },
        )
        assert hidden_payment.status_code == 404
        assert hidden_payment.json()["application_code"] == "sale_not_found"

        owner_movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(owner, "owner-movement"),
            json={
                "shift_id": str(owner.shift.id),
                "type": "CASH_IN",
                "amount": "10.00",
                "currency": "PEN",
                "reason": "Change fund",
            },
        )
        assert owner_movement.status_code == 201
        hidden_reversal_for_other_business = await client.post(
            f"/api/v1/cash-movements/{owner_movement.json()['id']}/reverse",
            headers=_headers(other_owner, "other-business-reversal"),
            json={"reason": "Must stay hidden"},
        )
        assert hidden_reversal_for_other_business.status_code == 404
        assert hidden_reversal_for_other_business.json()["application_code"] == (
            "cash_movement_not_found"
        )
        hidden_reversal = await client.post(
            f"/api/v1/cash-movements/{owner_movement.json()['id']}/reverse",
            headers=_headers(worker, "worker-reversal"),
            json={"reason": "Not authorized"},
        )
        assert hidden_reversal.status_code == 403
        assert hidden_reversal.json()["application_code"] == "permission_denied"

        own_movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(worker, "worker-own-movement"),
            json={
                "shift_id": str(worker.shift.id),
                "type": "CASH_DROP",
                "amount": "15.00",
                "currency": "PEN",
                "reason": "Safe drop",
            },
        )
        assert own_movement.status_code == 201

        worker.shift.opened_by_user_id = owner.user.id
        await business_session.flush()
        other_operator = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(worker, "worker-other-shift"),
            json={
                "shift_id": str(worker.shift.id),
                "type": "PAYOUT",
                "amount": "2.00",
                "currency": "PEN",
                "reason": "Supplies",
            },
        )
        assert other_operator.status_code == 403
        assert other_operator.json()["application_code"] == "permission_denied"
