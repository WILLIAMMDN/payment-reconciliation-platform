"""PostgreSQL integration tests for external POS companion mode."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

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


@dataclass(frozen=True, slots=True)
class ExternalPosEnv:
    user: UserRecord
    business: BusinessRecord
    branch: BranchRecord
    register: RegisterRecord


async def _create_env(session: AsyncSession, *, name: str) -> ExternalPosEnv:
    user = UserRecord()
    business = BusinessRecord(name=name, currency="PEN")
    session.add_all([user, business])
    await session.flush()
    session.add(
        MembershipRecord(
            business_id=business.id,
            user_id=user.id,
            role=BusinessRole.OWNER,
        )
    )
    branch = BranchRecord(
        business_id=business.id,
        name=f"{name} Uripa",
        address_text="Uripa",
    )
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Caja 02",
        code=f"C02-{business.id.hex[:8]}",
    )
    session.add(register)
    await session.flush()
    return ExternalPosEnv(user, business, branch, register)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(env: ExternalPosEnv, *, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


async def _configure_pos(
    client: AsyncClient,
    env: ExternalPosEnv,
) -> str:
    response = await client.post(
        "/api/v1/pos-integrations",
        json={
            "name": "PLAZITA POS",
            "provider_name": "Sistema actual PLAZITA",
            "connection_mode": "API",
        },
        headers=_headers(env),
    )
    assert response.status_code == 201
    integration_id = str(response.json()["id"])
    mapping = await client.post(
        f"/api/v1/pos-integrations/{integration_id}/mappings",
        json={
            "external_branch_key": "URIPA",
            "external_register_key": "CAJA-02",
            "branch_id": str(env.branch.id),
            "register_id": str(env.register.id),
        },
        headers=_headers(env),
    )
    assert mapping.status_code == 201
    return integration_id


def _sale_payload() -> dict[str, object]:
    return {
        "external_sale_id": "SALE-4381",
        "receipt_number": "B001-4381",
        "external_branch_key": "URIPA",
        "external_register_key": "CAJA-02",
        "total_amount": "22.50",
        "currency": "PEN",
        "occurred_at": "2026-09-18T18:42:00-05:00",
        "items": [
            {
                "line_number": 1,
                "external_product_id": "P-1",
                "sku": "SKU-1",
                "description": "Gaseosa",
                "quantity": "2.000",
                "unit_price": "5.00",
                "line_total": "10.00",
            },
            {
                "line_number": 2,
                "external_product_id": "P-2",
                "sku": "SKU-2",
                "description": "Detergente",
                "quantity": "1.000",
                "unit_price": "12.50",
                "line_total": "12.50",
            },
        ],
    }


@pytest.mark.anyio
async def test_external_pos_sale_can_be_imported_and_matched_to_digital_payment(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="PLAZITA")
    app = _app_using_session(business_session)

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        integration_id = await _configure_pos(client, env)
        imported = await client.post(
            f"/api/v1/pos-integrations/{integration_id}/sales",
            json=_sale_payload(),
            headers=_headers(env, key="import-sale-4381"),
        )
        assert imported.status_code == 201
        sale = imported.json()
        assert sale["external_sale_id"] == "SALE-4381"
        assert sale["branch_id"] == str(env.branch.id)
        assert sale["register_id"] == str(env.register.id)
        assert sale["total_amount"] == "22.50"
        assert [item["description"] for item in sale["items"]] == [
            "Gaseosa",
            "Detergente",
        ]

        payment = await client.post(
            "/api/v1/payments/quick-capture",
            json={
                "client_capture_id": str(uuid4()),
                "method": "YAPE",
                "amount": "22.50",
                "currency": "PEN",
                "occurred_at": datetime.now(UTC).isoformat(),
            },
            headers=_headers(env, key="payment-sale-4381"),
        )
        assert payment.status_code == 201
        payment_id = str(payment.json()["id"])

        matched = await client.post(
            f"/api/v1/external-sales/{sale['id']}/match-payment",
            json={"payment_id": payment_id},
            headers=_headers(env, key="match-sale-4381"),
        )
        assert matched.status_code == 201
        assert matched.json()["payment_id"] == payment_id

        detail = await client.get(
            f"/api/v1/external-sales/{sale['id']}",
            headers=_headers(env),
        )
        assert detail.status_code == 200
        assert detail.json()["matched_payment_id"] == payment_id
        assert detail.json()["payment_evidence_count"] == 0


@pytest.mark.anyio
async def test_reimport_with_same_source_id_and_changed_financial_data_conflicts(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="PLAZITA Conflict")
    app = _app_using_session(business_session)

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as client:
        integration_id = await _configure_pos(client, env)
        first = await client.post(
            f"/api/v1/pos-integrations/{integration_id}/sales",
            json=_sale_payload(),
            headers=_headers(env, key="import-original"),
        )
        assert first.status_code == 201

        changed_payload = _sale_payload()
        changed_payload["total_amount"] = "23.00"
        changed = await client.post(
            f"/api/v1/pos-integrations/{integration_id}/sales",
            json=changed_payload,
            headers=_headers(env, key="import-changed"),
        )
        assert changed.status_code == 409
        assert changed.json()["application_code"] == "external_sale_conflict"
