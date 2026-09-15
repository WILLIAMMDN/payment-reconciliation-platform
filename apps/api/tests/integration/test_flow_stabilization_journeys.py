"""Real PostgreSQL HTTP journeys for FLOW-STABILIZATION-001-API."""

from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


def _app_using_database(database: Database) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_database() -> Database:
        return database

    app.dependency_overrides[get_database] = use_database
    return app


async def test_business_to_reconciliation_http_journey(database: Database) -> None:
    """Bootstrap, operate, read, close, and reconcile through the real HTTP boundary."""
    async with database.transaction() as session:
        user = UserRecord()
        session.add(user)
        await session.flush()
        user_id = user.id

    app = _app_using_database(database)
    identity = {"X-Development-User-Id": str(user_id)}
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        empty = await client.get("/api/v1/businesses", headers=identity)
        assert empty.status_code == 200 and empty.json() == []

        first_business = await client.post(
            "/api/v1/businesses",
            headers={**identity, "Idempotency-Key": f"business-{uuid4().hex}"},
            json={
                "name": f"Journey cash {uuid4().hex[:8]}",
                "operating_mode": "SOLO",
                "currency": "PEN",
                "timezone": "America/Lima",
            },
        )
        assert first_business.status_code == 201, first_business.text
        first_business_id = first_business.json()["id"]
        one_business = await client.get("/api/v1/businesses", headers=identity)
        assert one_business.status_code == 200
        assert [item["id"] for item in one_business.json()] == [first_business_id]

        second_business = await client.post(
            "/api/v1/businesses",
            headers={**identity, "Idempotency-Key": f"business-{uuid4().hex}"},
            json={
                "name": f"Journey second {uuid4().hex[:8]}",
                "operating_mode": "TEAM",
                "currency": "PEN",
                "timezone": "America/Lima",
            },
        )
        assert second_business.status_code == 201, second_business.text
        second_business_id = second_business.json()["id"]
        two_businesses = await client.get("/api/v1/businesses", headers=identity)
        assert two_businesses.status_code == 200
        assert {item["id"] for item in two_businesses.json()} == {
            first_business_id,
            second_business_id,
        }

        first_context = await client.get(
            "/api/v1/businesses/current",
            headers={**identity, "X-Business-Id": first_business_id},
        )
        second_context = await client.get(
            "/api/v1/businesses/current",
            headers={**identity, "X-Business-Id": second_business_id},
        )
        assert first_context.status_code == second_context.status_code == 200
        assert first_context.json()["id"] == first_business_id
        assert second_context.json()["id"] == second_business_id

        headers = {**identity, "X-Business-Id": first_business_id}
        branch = await client.post(
            "/api/v1/branches",
            headers=headers,
            json={"name": "Principal"},
        )
        assert branch.status_code == 201, branch.text
        register = await client.post(
            "/api/v1/registers",
            headers=headers,
            json={
                "branch_id": branch.json()["id"],
                "name": "Caja principal",
                "code": f"J-{uuid4().hex[:8]}",
            },
        )
        assert register.status_code == 201, register.text
        shift = await client.post(
            "/api/v1/shifts/open",
            headers=headers,
            json={"register_id": register.json()["id"], "opening_cash": "100.00"},
        )
        assert shift.status_code == 201, shift.text
        shift_id = shift.json()["id"]
        current_shift = await client.get(
            f"/api/v1/shifts/current?register_id={register.json()['id']}",
            headers=headers,
        )
        assert current_shift.status_code == 200
        assert current_shift.json()["id"] == shift_id

        sale = await client.post(
            "/api/v1/sales",
            headers={**headers, "Idempotency-Key": f"sale-{uuid4().hex}"},
            json={
                "branch_id": branch.json()["id"],
                "register_id": register.json()["id"],
                "shift_id": shift_id,
                "sale_number": f"J-{uuid4().hex[:10]}",
                "total_amount": "50.25",
                "currency": "PEN",
            },
        )
        assert sale.status_code == 201, sale.text
        sale_id = sale.json()["id"]
        payment = await client.post(
            "/api/v1/payments",
            headers={**headers, "Idempotency-Key": f"payment-{uuid4().hex}"},
            json={
                "sale_id": sale_id,
                "method": "CASH",
                "amount": "50.25",
                "currency": "PEN",
            },
        )
        assert payment.status_code == 201, payment.text
        payment_id = payment.json()["id"]

        sale_detail = await client.get(f"/api/v1/sales/{sale_id}", headers=headers)
        sale_payments = await client.get(f"/api/v1/sales/{sale_id}/payments", headers=headers)
        payment_detail = await client.get(f"/api/v1/payments/{payment_id}", headers=headers)
        position = await client.get(f"/api/v1/shifts/{shift_id}/cash-position", headers=headers)
        assert sale_detail.status_code == 200 and sale_detail.json() == sale.json()
        assert sale_payments.status_code == 200
        assert sale_payments.json() == [payment.json()]
        assert payment_detail.status_code == 200 and payment_detail.json() == payment.json()
        assert position.status_code == 200
        assert position.json()["cash_payments"] == "50.25"
        assert position.json()["expected_cash"] == "150.25"

        close = await client.post(
            f"/api/v1/shifts/{shift_id}/close",
            headers={**headers, "Idempotency-Key": f"close-{uuid4().hex}"},
            json={"observed_cash": "150.25", "currency": "PEN"},
        )
        assert close.status_code == 201, close.text
        assert close.json()["status"] == "BALANCED"
        assert close.json()["difference_amount"] == "0.00"

        reconciliation = await client.post(
            f"/api/v1/shifts/{shift_id}/reconciliation",
            headers={**headers, "Idempotency-Key": f"reconciliation-{uuid4().hex}"},
        )
        assert reconciliation.status_code == 201, reconciliation.text
        latest = await client.get(
            f"/api/v1/shifts/{shift_id}/reconciliation/latest",
            headers=headers,
        )
        anomalies = await client.get(
            f"/api/v1/shifts/{shift_id}/anomalies",
            headers=headers,
        )
        assert latest.status_code == anomalies.status_code == 200
        assert latest.json()["id"] == reconciliation.json()["id"]
        assert anomalies.json()["reconciliation_run_id"] == reconciliation.json()["id"]
        assert anomalies.json()["summary"]["total_open_anomalies"] == 0
        assert anomalies.json()["anomalies"] == []

    async with database.transaction() as session:
        audit_count = await session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(AuditEventRecord.business_id == first_business_id)
        )
        outbox_count = await session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(OutboxEventRecord.business_id == first_business_id)
        )
        # Five financial events plus append-only BRANCH_CREATED and REGISTER_CREATED audits.
        assert audit_count == 7
        assert outbox_count == 5

    await app.state.database.dispose()
