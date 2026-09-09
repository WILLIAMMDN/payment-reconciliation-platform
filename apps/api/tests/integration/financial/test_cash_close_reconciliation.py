"""PostgreSQL integration tests for FIN-002 cash close reconciliation."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.cash_movements.application.use_cases import CreateCashMovement
from recon_api.modules.cash_movements.domain.enums import CashMovementType
from recon_api.modules.closing.application.use_cases import CloseShift
from recon_api.modules.closing.domain.errors import ShiftAlreadyClosedError
from recon_api.modules.closing.infrastructure.models import CashCloseRecord
from recon_api.modules.financial_controls.domain.errors import ShiftNotOpenError
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class CloseEnvironment:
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
    own_shift: bool = True,
) -> CloseEnvironment:
    user = UserRecord()
    opener = user if own_shift else UserRecord()
    business = BusinessRecord(name=name, currency="PEN")
    session.add_all([user, opener, business])
    await session.flush()
    session.add(MembershipRecord(business_id=business.id, user_id=user.id, role=role))
    branch = BranchRecord(business_id=business.id, name=f"{name} Branch")
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name=f"{name} Register",
        code=f"REG-{business.id.hex[:10]}",
    )
    session.add(register)
    await session.flush()
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=opener.id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    return CloseEnvironment(user, business, branch, register, shift)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(env: CloseEnvironment, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "X-Request-Id": f"request-{env.business.id.hex[:12]}",
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


async def _record_cash_and_payout(client: AsyncClient, env: CloseEnvironment) -> None:
    sale = await client.post(
        "/api/v1/sales",
        headers=_headers(env, "close-sale"),
        json={
            "branch_id": str(env.branch.id),
            "register_id": str(env.register.id),
            "shift_id": str(env.shift.id),
            "sale_number": f"V-{env.shift.id.hex[:8]}",
            "total_amount": "50.00",
            "currency": "PEN",
        },
    )
    assert sale.status_code == 201
    payment = await client.post(
        "/api/v1/payments",
        headers=_headers(env, "close-payment"),
        json={
            "sale_id": sale.json()["id"],
            "method": "CASH",
            "amount": "50.00",
            "currency": "PEN",
        },
    )
    assert payment.status_code == 201
    payout = await client.post(
        "/api/v1/cash-movements",
        headers=_headers(env, "close-payout"),
        json={
            "shift_id": str(env.shift.id),
            "type": "PAYOUT",
            "amount": "20.00",
            "currency": "PEN",
            "reason": "Store supplies",
        },
    )
    assert payout.status_code == 201


async def test_balanced_position_close_replay_read_and_post_close_immutability(
    business_session: AsyncSession,
) -> None:
    env = await _environment(business_session, name="FIN Close Balanced")
    other = await _environment(business_session, name="FIN Close Other")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _record_cash_and_payout(client, env)
        position = await client.get(
            f"/api/v1/shifts/{env.shift.id}/cash-position", headers=_headers(env)
        )
        assert position.status_code == 200
        assert position.json() | {"calculated_at": None} == {
            "shift_id": str(env.shift.id),
            "currency": "PEN",
            "opening_cash": "100.00",
            "cash_payments": "50.00",
            "cash_in": "0.00",
            "payout": "20.00",
            "cash_drop": "0.00",
            "reversals": {"cash_in": "0.00", "payout": "0.00", "cash_drop": "0.00"},
            "expected_cash": "130.00",
            "calculated_at": None,
        }

        missing_key = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env),
            json={"observed_cash": "130.00", "currency": "PEN"},
        )
        assert missing_key.status_code == 422
        assert missing_key.json()["application_code"] == "idempotency_key_required"

        closed = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, "close-balanced"),
            json={"observed_cash": "130.00", "currency": "PEN"},
        )
        assert closed.status_code == 201
        body = closed.json()
        assert body["expected_cash"] == "130.00"
        assert body["observed_cash"] == "130.00"
        assert body["difference_amount"] == "0.00"
        assert body["status"] == "BALANCED"
        assert body["closed_by_user_id"] == str(env.user.id)

        replay = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, "close-balanced"),
            json={"observed_cash": "130.00", "currency": "PEN"},
        )
        assert replay.status_code == 201
        assert replay.json() == body

        conflict = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, "close-balanced"),
            json={"observed_cash": "131.00", "currency": "PEN"},
        )
        assert conflict.status_code == 409
        assert conflict.json()["application_code"] == "idempotency_conflict"

        duplicate = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, "close-again"),
            json={"observed_cash": "130.00", "currency": "PEN"},
        )
        assert duplicate.status_code == 409
        assert duplicate.json()["application_code"] == "shift_already_closed"

        read = await client.get(f"/api/v1/shifts/{env.shift.id}/cash-close", headers=_headers(env))
        assert read.status_code == 200
        assert read.json() == body
        hidden = await client.get(
            f"/api/v1/shifts/{env.shift.id}/cash-close", headers=_headers(other)
        )
        assert hidden.status_code == 404
        assert hidden.json()["application_code"] == "cash_close_not_found"

        rejected_sale = await client.post(
            "/api/v1/sales",
            headers=_headers(env, "post-close-sale"),
            json={
                "branch_id": str(env.branch.id),
                "register_id": str(env.register.id),
                "shift_id": str(env.shift.id),
                "sale_number": "V-POST-CLOSE",
                "total_amount": "1.00",
                "currency": "PEN",
            },
        )
        assert rejected_sale.status_code == 409
        assert rejected_sale.json()["application_code"] == "shift_not_open"
        rejected_movement = await client.post(
            "/api/v1/cash-movements",
            headers=_headers(env, "post-close-movement"),
            json={
                "shift_id": str(env.shift.id),
                "type": "CASH_IN",
                "amount": "1.00",
                "currency": "PEN",
                "reason": "Too late",
            },
        )
        assert rejected_movement.status_code == 409
        assert rejected_movement.json()["application_code"] == "shift_not_open"

    await business_session.refresh(env.shift)
    assert env.shift.status == "CLOSED"
    assert env.shift.closed_by_user_id == env.user.id
    assert env.shift.closed_at is not None
    close_events = await business_session.scalar(
        select(func.count())
        .select_from(AuditEventRecord)
        .where(
            AuditEventRecord.business_id == env.business.id,
            AuditEventRecord.action == "CASH_CLOSE_COMPLETED",
        )
    )
    outbox_events = await business_session.scalar(
        select(func.count())
        .select_from(OutboxEventRecord)
        .where(
            OutboxEventRecord.business_id == env.business.id,
            OutboxEventRecord.event_type == "CASH_CLOSE_COMPLETED",
        )
    )
    assert close_events == 1
    assert outbox_events == 1


@pytest.mark.parametrize(
    ("observed", "difference", "status_value"),
    [("125.00", "-5.00", "DIFFERENCE"), ("135.00", "5.00", "DIFFERENCE")],
)
async def test_shortage_and_overage(
    business_session: AsyncSession,
    observed: str,
    difference: str,
    status_value: str,
) -> None:
    env = await _environment(business_session, name=f"FIN Close {observed}")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await _record_cash_and_payout(client, env)
        response = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, f"close-{observed}"),
            json={"observed_cash": observed, "currency": "PEN"},
        )
    assert response.status_code == 201
    assert response.json()["difference_amount"] == difference
    assert response.json()["status"] == status_value


@pytest.mark.parametrize("role", [BusinessRole.OWNER, BusinessRole.ADMIN, BusinessRole.WORKER])
async def test_owner_admin_and_worker_own_shift_can_close(
    business_session: AsyncSession,
    role: BusinessRole,
) -> None:
    env = await _environment(business_session, name=f"FIN Auth {role}", role=role)
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            f"/api/v1/shifts/{env.shift.id}/close",
            headers=_headers(env, f"auth-{role}"),
            json={"observed_cash": "100.00", "currency": "PEN"},
        )
    assert response.status_code == 201


async def test_worker_cannot_close_a_foreign_shift_and_currency_must_match(
    business_session: AsyncSession,
) -> None:
    worker = await _environment(
        business_session,
        name="FIN Foreign Worker",
        role=BusinessRole.WORKER,
        own_shift=False,
    )
    owner = await _environment(business_session, name="FIN Currency")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        denied = await client.post(
            f"/api/v1/shifts/{worker.shift.id}/close",
            headers=_headers(worker, "worker-foreign"),
            json={"observed_cash": "100.00", "currency": "PEN"},
        )
        assert denied.status_code == 403
        assert denied.json()["application_code"] == "permission_denied"
        mismatch = await client.post(
            f"/api/v1/shifts/{owner.shift.id}/close",
            headers=_headers(owner, "close-currency"),
            json={"observed_cash": "100.00", "currency": "USD"},
        )
        assert mismatch.status_code == 409
        assert mismatch.json()["application_code"] == "currency_mismatch"


async def _committed_environment(database: Database) -> tuple[Business, UUID, UUID]:
    async with database.transaction() as session:
        env = await _environment(session, name=f"FIN Concurrent {uuid4().hex}")
        business = Business(
            id=env.business.id,
            name=env.business.name,
            currency=env.business.currency,
            timezone=env.business.timezone,
            created_at=env.business.created_at,
            updated_at=env.business.updated_at,
        )
        return business, env.user.id, env.shift.id


async def _close(
    database: Database,
    *,
    business: Business,
    user_id: UUID,
    shift_id: UUID,
    key: str,
    observed: Decimal = Decimal("100.00"),
) -> dict[str, object]:
    async with database.transaction() as session:
        return await CloseShift(session).execute(
            business=business,
            role=BusinessRole.OWNER,
            actor_user_id=user_id,
            shift_id=shift_id,
            observed_cash=observed,
            currency="PEN",
            idempotency_key=key,
            request_id=f"request-{key}",
        )


async def test_two_concurrent_closes_create_one_snapshot(database: Database) -> None:
    business, user_id, shift_id = await _committed_environment(database)
    results = await asyncio.gather(
        _close(database, business=business, user_id=user_id, shift_id=shift_id, key="close-a"),
        _close(database, business=business, user_id=user_id, shift_id=shift_id, key="close-b"),
        return_exceptions=True,
    )
    assert sum(isinstance(result, dict) for result in results) == 1
    assert sum(isinstance(result, ShiftAlreadyClosedError) for result in results) == 1
    async with database.transaction() as session:
        count = await session.scalar(
            select(func.count())
            .select_from(CashCloseRecord)
            .where(
                CashCloseRecord.business_id == business.id,
                CashCloseRecord.shift_id == shift_id,
            )
        )
    assert count == 1


async def test_concurrent_same_key_closes_replay_exact_response(database: Database) -> None:
    business, user_id, shift_id = await _committed_environment(database)
    first, second = await asyncio.gather(
        _close(database, business=business, user_id=user_id, shift_id=shift_id, key="same-close"),
        _close(database, business=business, user_id=user_id, shift_id=shift_id, key="same-close"),
    )
    assert first == second
    async with database.transaction() as session:
        close_count = await session.scalar(
            select(func.count())
            .select_from(CashCloseRecord)
            .where(
                CashCloseRecord.business_id == business.id,
                CashCloseRecord.shift_id == shift_id,
            )
        )
        key_count = await session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == business.id,
                IdempotencyKeyRecord.key == "same-close",
            )
        )
    assert close_count == 1
    assert key_count == 1


async def test_movement_first_is_included_by_concurrent_close(database: Database) -> None:
    business, user_id, shift_id = await _committed_environment(database)
    movement_flushed = asyncio.Event()
    close_started = asyncio.Event()
    allow_movement_commit = asyncio.Event()

    async def movement() -> None:
        async with database.transaction() as session:
            await CreateCashMovement(session).execute(
                business=business,
                role=BusinessRole.OWNER,
                actor_user_id=user_id,
                shift_id=shift_id,
                movement_type=CashMovementType.CASH_IN,
                amount=Decimal("10.00"),
                currency="PEN",
                reason="Movement wins lock",
                idempotency_key="movement-first",
                request_id="request-movement-first",
            )
            movement_flushed.set()
            await allow_movement_commit.wait()

    async def close() -> dict[str, object]:
        await movement_flushed.wait()
        close_started.set()
        return await _close(
            database,
            business=business,
            user_id=user_id,
            shift_id=shift_id,
            key="close-after-movement",
            observed=Decimal("110.00"),
        )

    movement_task = asyncio.create_task(movement())
    close_task = asyncio.create_task(close())
    await close_started.wait()
    allow_movement_commit.set()
    await movement_task
    close_body = await close_task
    assert close_body["net_cash_in"] == "10.00"
    assert close_body["expected_cash"] == "110.00"


async def test_close_first_rejects_concurrent_movement(database: Database) -> None:
    business, user_id, shift_id = await _committed_environment(database)
    close_flushed = asyncio.Event()
    movement_started = asyncio.Event()
    allow_close_commit = asyncio.Event()

    async def close() -> None:
        async with database.transaction() as session:
            await CloseShift(session).execute(
                business=business,
                role=BusinessRole.OWNER,
                actor_user_id=user_id,
                shift_id=shift_id,
                observed_cash=Decimal("100.00"),
                currency="PEN",
                idempotency_key="close-first",
                request_id="request-close-first",
            )
            close_flushed.set()
            await allow_close_commit.wait()

    async def movement() -> None:
        await close_flushed.wait()
        movement_started.set()
        async with database.transaction() as session:
            await CreateCashMovement(session).execute(
                business=business,
                role=BusinessRole.OWNER,
                actor_user_id=user_id,
                shift_id=shift_id,
                movement_type=CashMovementType.CASH_IN,
                amount=Decimal("10.00"),
                currency="PEN",
                reason="Too late",
                idempotency_key="movement-after-close",
                request_id="request-movement-after-close",
            )

    close_task = asyncio.create_task(close())
    movement_task = asyncio.create_task(movement())
    await movement_started.wait()
    allow_close_commit.set()
    await close_task
    with pytest.raises(ShiftNotOpenError):
        await movement_task
