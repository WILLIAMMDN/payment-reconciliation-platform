"""HTTP enforcement coverage for FULL and DIGITAL_ONLY product boundaries."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.domain.permissions import AuthorizationPolicy, Permission
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class WorkflowEnvironment:
    user: UserRecord
    business: BusinessRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _environment(
    session: AsyncSession,
    *,
    name: str,
    workflow_mode: BusinessWorkflowMode,
    role: BusinessRole = BusinessRole.OWNER,
) -> WorkflowEnvironment:
    user = UserRecord()
    business = BusinessRecord(
        name=name,
        currency="PEN",
        workflow_mode=workflow_mode,
    )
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
    return WorkflowEnvironment(user, business, branch, register, shift)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(env: WorkflowEnvironment, *, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _sale_payload(env: WorkflowEnvironment) -> dict[str, str]:
    return {
        "branch_id": str(env.branch.id),
        "register_id": str(env.register.id),
        "shift_id": str(env.shift.id),
        "sale_number": f"SALE-{env.business.id.hex[:8]}",
        "total_amount": "25.00",
        "currency": "PEN",
    }


async def test_full_owner_keeps_current_capabilities_and_can_create_sale(
    business_session: AsyncSession,
) -> None:
    env = await _environment(
        business_session,
        name="Full workflow",
        workflow_mode=BusinessWorkflowMode.FULL,
    )
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        current = await client.get("/api/v1/businesses/current", headers=_headers(env))
        sale = await client.post(
            "/api/v1/sales",
            headers=_headers(env, key=f"sale-{uuid4()}"),
            json=_sale_payload(env),
        )

    assert current.status_code == 200
    assert current.json()["permissions"] == [
        permission.value
        for permission in AuthorizationPolicy.permissions_for(
            BusinessRole.OWNER,
            BusinessWorkflowMode.FULL,
        )
    ]
    assert sale.status_code == 201
    assert sale.json()["sale_number"] == _sale_payload(env)["sale_number"]


async def test_digital_only_owner_rejects_sales_cash_registers_shifts_and_closing(
    business_session: AsyncSession,
) -> None:
    env = await _environment(
        business_session,
        name="Digital owner",
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY,
    )
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        responses = [
            await client.post(
                "/api/v1/sales",
                headers=_headers(env, key=f"sale-{uuid4()}"),
                json=_sale_payload(env),
            ),
            await client.get("/api/v1/sales", headers=_headers(env)),
            await client.post(
                "/api/v1/payments",
                headers=_headers(env, key=f"cash-{uuid4()}"),
                json={
                    "sale_id": str(uuid4()),
                    "method": "CASH",
                    "amount": "25.00",
                    "currency": "PEN",
                },
            ),
            await client.post(
                "/api/v1/shifts/open",
                headers=_headers(env),
                json={"register_id": str(env.register.id), "opening_cash": "100.00"},
            ),
            await client.get(f"/api/v1/shifts/{env.shift.id}", headers=_headers(env)),
            await client.post(
                "/api/v1/cash-movements",
                headers=_headers(env, key=f"movement-{uuid4()}"),
                json={
                    "shift_id": str(env.shift.id),
                    "type": "CASH_IN",
                    "amount": "10.00",
                    "currency": "PEN",
                    "reason": "Float top-up",
                },
            ),
            await client.get(
                f"/api/v1/shifts/{env.shift.id}/cash-position",
                headers=_headers(env),
            ),
            await client.post(
                f"/api/v1/shifts/{env.shift.id}/close",
                headers=_headers(env, key=f"close-{uuid4()}"),
                json={"observed_cash": "100.00", "currency": "PEN"},
            ),
            await client.get("/api/v1/registers", headers=_headers(env)),
        ]

    assert all(response.status_code == 403 for response in responses)
    assert all(response.json()["application_code"] == "permission_denied" for response in responses)


async def test_digital_only_owner_can_create_and_read_digital_collection(
    business_session: AsyncSession,
) -> None:
    env = await _environment(
        business_session,
        name="Digital collection",
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY,
    )
    app = _app_using_session(business_session)
    payload = {
        "client_capture_id": str(uuid4()),
        "method": "YAPE",
        "amount": "18.50",
        "currency": "PEN",
        "occurred_at": "2026-09-16T12:00:00Z",
    }

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        created = await client.post(
            "/api/v1/payments/quick-capture",
            headers=_headers(env, key=f"capture-{uuid4()}"),
            json=payload,
        )
        listed = await client.get("/api/v1/payments", headers=_headers(env))

    assert created.status_code == 201
    assert created.json()["method"] == "YAPE"
    assert created.json()["source"] == "QUICK_CAPTURE"
    assert listed.status_code == 200
    assert [payment["id"] for payment in listed.json()] == [created.json()["id"]]


async def test_digital_only_worker_current_context_contains_only_valid_capabilities(
    business_session: AsyncSession,
) -> None:
    env = await _environment(
        business_session,
        name="Digital worker",
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY,
        role=BusinessRole.WORKER,
    )
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        current = await client.get("/api/v1/businesses/current", headers=_headers(env))

    assert current.status_code == 200
    assert current.json()["permissions"] == [
        Permission.VIEW_BRANCH.value,
        Permission.VIEW_PAYMENT.value,
        Permission.CREATE_DIGITAL_PAYMENT.value,
        Permission.CREATE_PAYMENT_EVIDENCE.value,
        Permission.REVIEW_PAYMENT_EVIDENCE.value,
    ]
