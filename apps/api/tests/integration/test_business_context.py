"""PostgreSQL and HTTP integration tests for membership-based business isolation."""

from collections.abc import AsyncIterator
from uuid import UUID

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
)
from recon_api.modules.businesses.domain.permissions import AuthorizationPolicy, Permission
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.businesses.infrastructure.repositories import (
    SqlAlchemyBusinessContextRepository,
)
from recon_api.modules.financial_controls.infrastructure.models import AuditEventRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


async def _persist_user_and_business(
    session: AsyncSession,
    *,
    role: BusinessRole | None = None,
) -> tuple[UserRecord, BusinessRecord, MembershipRecord | None]:
    user = UserRecord()
    business = BusinessRecord(name="Negocio de prueba")
    session.add_all([user, business])
    await session.flush()

    membership = None
    if role is not None:
        membership = MembershipRecord(
            business_id=business.id,
            user_id=user.id,
            role=role,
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


async def _get_current_business(
    app: FastAPI,
    *,
    user_id: UUID,
    business_id: UUID,
) -> Response:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        return await client.get(
            "/api/v1/businesses/current",
            headers={
                "X-Development-User-Id": str(user_id),
                "X-Business-Id": str(business_id),
            },
        )


async def test_create_business_uses_peru_defaults(business_session: AsyncSession) -> None:
    business = BusinessRecord(name="Bodega Lima")
    business_session.add(business)

    await business_session.flush()

    assert business.id is not None
    assert business.currency == "PEN"
    assert business.timezone == "America/Lima"
    assert business.operating_mode is BusinessOperatingMode.SOLO
    assert business.workflow_mode is BusinessWorkflowMode.FULL
    assert business.created_at is not None
    assert business.updated_at is not None


async def test_create_membership_for_business_and_user(business_session: AsyncSession) -> None:
    user, business, membership = await _persist_user_and_business(
        business_session,
        role=BusinessRole.WORKER,
    )

    assert membership is not None
    assert membership.business_id == business.id
    assert membership.user_id == user.id
    assert membership.role is BusinessRole.WORKER


async def test_owner_membership_resolves_business_context(
    business_session: AsyncSession,
) -> None:
    user, business, membership = await _persist_user_and_business(
        business_session,
        role=BusinessRole.OWNER,
    )

    context = await SqlAlchemyBusinessContextRepository(business_session).find_for_membership(
        user_id=user.id,
        business_id=business.id,
    )

    assert context is not None
    assert membership is not None
    assert context.current_business.id == business.id
    assert context.current_user.id == user.id
    assert context.membership.id == membership.id
    assert context.membership.role is BusinessRole.OWNER


@pytest.mark.parametrize("role", list(BusinessRole))
async def test_user_resolves_current_business_through_request_context(
    business_session: AsyncSession,
    role: BusinessRole,
) -> None:
    user, business, _ = await _persist_user_and_business(
        business_session,
        role=role,
    )
    app = _app_using_session(business_session)

    response = await _get_current_business(app, user_id=user.id, business_id=business.id)
    await app.state.database.dispose()

    assert response.status_code == 200
    assert response.json()["id"] == str(business.id)
    assert response.json()["currency"] == "PEN"
    assert response.json()["operating_mode"] == BusinessOperatingMode.SOLO.value
    assert response.json()["workflow_mode"] == BusinessWorkflowMode.FULL.value
    assert response.json()["role"] == role.value
    assert response.json()["permissions"] == [
        permission.value for permission in AuthorizationPolicy.permissions_for(role)
    ]
    if role is BusinessRole.WORKER:
        assert Permission.CREATE_BRANCH.value not in response.json()["permissions"]
        assert Permission.CREATE_REGISTER.value not in response.json()["permissions"]
        assert Permission.REVERSE_CASH_MOVEMENT.value not in response.json()["permissions"]
        assert Permission.VIEW_FINANCIAL_AUDIT.value not in response.json()["permissions"]


async def test_list_businesses_returns_only_current_user_memberships(
    business_session: AsyncSession,
) -> None:
    user_a, business_a, _ = await _persist_user_and_business(
        business_session,
        role=BusinessRole.OWNER,
    )
    user_b, business_b, _ = await _persist_user_and_business(
        business_session,
        role=BusinessRole.ADMIN,
    )
    business_a.operating_mode = BusinessOperatingMode.TEAM
    await business_session.flush()
    app = _app_using_session(business_session)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get(
            "/api/v1/businesses",
            headers={"X-Development-User-Id": str(user_a.id)},
        )
    await app.state.database.dispose()

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(business_a.id),
            "name": business_a.name,
            "currency": business_a.currency,
            "timezone": business_a.timezone,
            "operating_mode": BusinessOperatingMode.TEAM.value,
            "workflow_mode": BusinessWorkflowMode.FULL.value,
            "role": BusinessRole.OWNER.value,
        }
    ]
    assert str(business_b.id) not in response.text
    assert str(user_b.id) not in response.text


async def test_owner_updates_workflow_mode_with_audit_and_current_projection(
    business_session: AsyncSession,
) -> None:
    user, business, _ = await _persist_user_and_business(
        business_session,
        role=BusinessRole.OWNER,
    )
    app = _app_using_session(business_session)
    transport = ASGITransport(app=app)
    headers = {
        "X-Development-User-Id": str(user.id),
        "X-Business-Id": str(business.id),
    }
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        updated = await client.patch(
            "/api/v1/businesses/current",
            headers=headers,
            json={"workflow_mode": "DIGITAL_ONLY"},
        )
        current = await client.get("/api/v1/businesses/current", headers=headers)

    assert updated.status_code == 200
    assert updated.json()["workflow_mode"] == "DIGITAL_ONLY"
    assert updated.json()["permissions"] == [
        permission.value
        for permission in AuthorizationPolicy.permissions_for(
            BusinessRole.OWNER,
            BusinessWorkflowMode.DIGITAL_ONLY,
        )
    ]
    assert Permission.CREATE_SALE.value not in updated.json()["permissions"]
    assert Permission.CREATE_DIGITAL_PAYMENT.value in updated.json()["permissions"]
    assert current.status_code == 200
    assert current.json()["workflow_mode"] == "DIGITAL_ONLY"
    assert current.json()["permissions"] == updated.json()["permissions"]
    audit = await business_session.scalar(
        select(AuditEventRecord).where(
            AuditEventRecord.business_id == business.id,
            AuditEventRecord.action == "BUSINESS_UPDATED",
        )
    )
    assert audit is not None
    assert audit.before_json is not None and audit.after_json is not None
    assert audit.before_json["workflow_mode"] == "FULL"
    assert audit.after_json["workflow_mode"] == "DIGITAL_ONLY"


async def test_membership_is_unique_per_business_and_user(
    business_session: AsyncSession,
) -> None:
    user, business, _ = await _persist_user_and_business(
        business_session,
        role=BusinessRole.OWNER,
    )
    business_session.add(
        MembershipRecord(
            business_id=business.id,
            user_id=user.id,
            role=BusinessRole.ADMIN,
        )
    )

    with pytest.raises(IntegrityError):
        await business_session.flush()


async def test_membership_in_business_a_does_not_grant_business_b_access(
    business_session: AsyncSession,
) -> None:
    user, _, _ = await _persist_user_and_business(
        business_session,
        role=BusinessRole.OWNER,
    )
    business_b = BusinessRecord(name="Negocio B")
    business_session.add(business_b)
    await business_session.flush()
    app = _app_using_session(business_session)

    response = await _get_current_business(app, user_id=user.id, business_id=business_b.id)
    await app.state.database.dispose()

    assert response.status_code == 403
    assert response.json()["application_code"] == "business_access_denied"


async def test_nonexistent_membership_is_denied(business_session: AsyncSession) -> None:
    user, business, _ = await _persist_user_and_business(business_session)
    app = _app_using_session(business_session)

    response = await _get_current_business(app, user_id=user.id, business_id=business.id)
    await app.state.database.dispose()

    assert response.status_code == 403
    assert response.json()["application_code"] == "business_access_denied"
