"""PostgreSQL and HTTP coverage for SaaS subscriptions and entitlements."""

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import AuditEventRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.subscriptions.domain.enums import EntitlementValueType
from recon_api.modules.subscriptions.infrastructure.models import (
    BusinessSubscriptionRecord,
    PlanEntitlementRecord,
    PlanRecord,
)

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_test_session() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_database_session] = use_test_session
    return app


async def _member(
    session: AsyncSession, business: BusinessRecord, role: BusinessRole
) -> UserRecord:
    user = UserRecord()
    session.add(user)
    await session.flush()
    session.add(MembershipRecord(business_id=business.id, user_id=user.id, role=role))
    await session.flush()
    return user


async def test_owner_and_admin_can_view_subscription_while_worker_is_denied(
    business_session: AsyncSession,
) -> None:
    business = BusinessRecord(name="Negocio con plan")
    plan = PlanRecord(code="INTERNAL_TEST", display_name="Plan configurado", is_visible=True)
    business_session.add_all([business, plan])
    await business_session.flush()
    business_session.add(BusinessSubscriptionRecord(business_id=business.id, plan_id=plan.id))
    owner = await _member(business_session, business, BusinessRole.OWNER)
    admin = await _member(business_session, business, BusinessRole.ADMIN)
    worker = await _member(business_session, business, BusinessRole.WORKER)

    app = _app_using_session(business_session)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        for user in (owner, admin):
            response = await client.get(
                "/api/v1/subscription/current",
                headers={
                    "X-Business-Id": str(business.id),
                    "X-Development-User-Id": str(user.id),
                },
            )
            assert response.status_code == 200
            assert response.json()["subscription"]["plan"]["code"] == "INTERNAL_TEST"

        catalog = await client.get(
            "/api/v1/subscription/plans",
            headers={
                "X-Business-Id": str(business.id),
                "X-Development-User-Id": str(admin.id),
            },
        )
        assert catalog.status_code == 200
        assert [item["code"] for item in catalog.json()] == ["INTERNAL_TEST"]

        denied = await client.get(
            "/api/v1/subscription/current",
            headers={
                "X-Business-Id": str(business.id),
                "X-Development-User-Id": str(worker.id),
            },
        )
        assert denied.status_code == 403
        assert denied.json()["application_code"] == "permission_denied"

    audit_count = await business_session.scalar(
        select(func.count())
        .select_from(AuditEventRecord)
        .where(AuditEventRecord.business_id == business.id)
    )
    assert audit_count == 0


async def test_current_subscription_is_tenant_scoped_and_missing_plan_is_explicit(
    business_session: AsyncSession,
) -> None:
    business_a = BusinessRecord(name="Negocio A")
    business_b = BusinessRecord(name="Negocio B")
    plan = PlanRecord(code="TENANT_TEST", display_name="Plan real de prueba")
    user = UserRecord()
    business_session.add_all([business_a, business_b, plan, user])
    await business_session.flush()
    business_session.add_all(
        [
            MembershipRecord(business_id=business_a.id, user_id=user.id, role=BusinessRole.OWNER),
            MembershipRecord(business_id=business_b.id, user_id=user.id, role=BusinessRole.OWNER),
            BusinessSubscriptionRecord(business_id=business_a.id, plan_id=plan.id),
        ]
    )
    await business_session.flush()

    app = _app_using_session(business_session)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        headers = {"X-Development-User-Id": str(user.id)}
        response_a = await client.get(
            "/api/v1/subscription/current",
            headers={**headers, "X-Business-Id": str(business_a.id)},
        )
        response_b = await client.get(
            "/api/v1/subscription/current",
            headers={**headers, "X-Business-Id": str(business_b.id)},
        )

    assert response_a.status_code == 200
    assert response_a.json()["business_id"] == str(business_a.id)
    assert response_a.json()["subscription"]["plan"]["code"] == "TENANT_TEST"
    assert response_b.status_code == 200
    assert response_b.json() == {
        "business_id": str(business_b.id),
        "subscription": None,
        "capabilities": [],
        "billing_management_configured": False,
    }


async def test_boolean_limit_usage_and_inactive_plan_resolution(
    business_session: AsyncSession,
) -> None:
    business = BusinessRecord(name="Negocio plan inactivo")
    plan = PlanRecord(
        code="INACTIVE_TEST",
        display_name="Plan inactivo",
        is_active=False,
        is_visible=True,
    )
    business_session.add_all([business, plan])
    await business_session.flush()
    business_session.add_all(
        [
            PlanEntitlementRecord(
                plan_id=plan.id,
                key="reports.basic",
                display_name="Reportes básicos",
                value_type=EntitlementValueType.BOOLEAN,
                boolean_value=True,
                sort_order=0,
            ),
            PlanEntitlementRecord(
                plan_id=plan.id,
                key="team.users",
                display_name="Usuarios del equipo",
                value_type=EntitlementValueType.LIMIT,
                limit_value=7,
                sort_order=1,
            ),
            BusinessSubscriptionRecord(business_id=business.id, plan_id=plan.id),
        ]
    )
    user = await _member(business_session, business, BusinessRole.OWNER)

    app = _app_using_session(business_session)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        headers = {
            "X-Business-Id": str(business.id),
            "X-Development-User-Id": str(user.id),
        }
        current = await client.get("/api/v1/subscription/current", headers=headers)
        catalog = await client.get("/api/v1/subscription/plans", headers=headers)

    assert current.status_code == 200
    data = current.json()
    assert data["subscription"]["plan"]["is_active"] is False
    assert [capability["enabled"] for capability in data["capabilities"]] == [False, False]
    assert data["capabilities"][0]["boolean_value"] is True
    assert data["capabilities"][1]["limit"] == 7
    assert data["capabilities"][1]["usage"] is None
    assert catalog.status_code == 200
    assert catalog.json() == []


async def test_entitlement_storage_rejects_ambiguous_typed_values(
    business_session: AsyncSession,
) -> None:
    plan = PlanRecord(code="STRICT_TYPES", display_name="Strict types")
    business_session.add(plan)
    await business_session.flush()
    business_session.add(
        PlanEntitlementRecord(
            plan_id=plan.id,
            key="invalid.ambiguous",
            display_name="Invalid ambiguous value",
            value_type=EntitlementValueType.BOOLEAN,
            boolean_value=True,
            limit_value=3,
        )
    )

    with pytest.raises(IntegrityError):
        await business_session.flush()
    await business_session.rollback()
