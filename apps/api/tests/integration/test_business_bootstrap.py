"""PostgreSQL integration coverage for authenticated business onboarding."""

import asyncio
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import func, select

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
)
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


def _app_using_database(database: Database) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_test_database() -> Database:
        return database

    app.dependency_overrides[get_database] = use_test_database
    return app


async def _persist_user(database: Database) -> UserRecord:
    async with database.transaction() as session:
        user = UserRecord()
        session.add(user)
        await session.flush()
        return user


async def _post_business(
    app: FastAPI,
    *,
    user_id: UUID,
    key: str,
    name: str = "Bodega William",
    operating_mode: str = "SOLO",
    workflow_mode: str = "FULL",
    currency: str = "PEN",
    timezone: str = "America/Lima",
    raise_app_exceptions: bool = True,
) -> Response:
    transport = ASGITransport(app=app, raise_app_exceptions=raise_app_exceptions)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        return await client.post(
            "/api/v1/businesses",
            headers={
                "X-Development-User-Id": str(user_id),
                "Idempotency-Key": key,
            },
            json={
                "name": name,
                "operating_mode": operating_mode,
                "workflow_mode": workflow_mode,
                "currency": currency,
                "timezone": timezone,
            },
        )


@pytest.mark.parametrize("workflow_mode", list(BusinessWorkflowMode))
@pytest.mark.parametrize("operating_mode", list(BusinessOperatingMode))
async def test_create_business_bootstraps_exactly_one_owner(
    database: Database,
    operating_mode: BusinessOperatingMode,
    workflow_mode: BusinessWorkflowMode,
) -> None:
    user = await _persist_user(database)
    app = _app_using_database(database)

    response = await _post_business(
        app,
        user_id=user.id,
        key=f"create-{operating_mode.value.lower()}-{uuid4()}",
        operating_mode=operating_mode.value,
        workflow_mode=workflow_mode.value,
    )
    await app.state.database.dispose()

    assert response.status_code == 201
    body = response.json()
    assert body["operating_mode"] == operating_mode.value
    assert body["workflow_mode"] == workflow_mode.value
    assert body["role"] == BusinessRole.OWNER.value

    async with database.transaction() as session:
        business_id = UUID(body["id"])
        business = await session.get(BusinessRecord, business_id)
        memberships = (
            await session.scalars(
                select(MembershipRecord).where(MembershipRecord.business_id == business_id)
            )
        ).all()
        audit = await session.scalar(
            select(AuditEventRecord).where(
                AuditEventRecord.business_id == business_id,
                AuditEventRecord.action == "BUSINESS_CREATED",
            )
        )
        outbox = await session.scalar(
            select(OutboxEventRecord).where(
                OutboxEventRecord.business_id == business_id,
                OutboxEventRecord.event_type == "business.created",
            )
        )

        assert business is not None
        assert business.operating_mode is operating_mode
        assert business.workflow_mode is workflow_mode
        assert len(memberships) == 1
        assert memberships[0].user_id == user.id
        assert memberships[0].role is BusinessRole.OWNER
        assert not any(item.role is BusinessRole.WORKER for item in memberships)
        assert audit is not None
        assert audit.actor_user_id == user.id
        assert outbox is not None
        assert outbox.payload == {
            "business_id": str(business_id),
            "owner_user_id": str(user.id),
            "operating_mode": operating_mode.value,
            "workflow_mode": workflow_mode.value,
        }


async def test_create_business_replays_and_rejects_changed_payload(database: Database) -> None:
    user = await _persist_user(database)
    app = _app_using_database(database)
    key = f"create-replay-{uuid4()}"

    first = await _post_business(app, user_id=user.id, key=key)
    replay = await _post_business(app, user_id=user.id, key=key)
    conflict = await _post_business(
        app,
        user_id=user.id,
        key=key,
        name="Payload distinto",
    )
    await app.state.database.dispose()

    assert first.status_code == 201
    assert first.json()["workflow_mode"] == "FULL"
    assert replay.status_code == 201
    assert replay.json() == first.json()
    assert conflict.status_code == 409
    assert conflict.json()["application_code"] == "idempotency_conflict"

    async with database.transaction() as session:
        business_id = UUID(first.json()["id"])
        assert (
            await session.scalar(
                select(func.count())
                .select_from(BusinessRecord)
                .where(BusinessRecord.id == business_id)
            )
            == 1
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(MembershipRecord)
                .where(MembershipRecord.business_id == business_id)
            )
            == 1
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(IdempotencyKeyRecord)
                .where(
                    IdempotencyKeyRecord.actor_user_id == user.id,
                    IdempotencyKeyRecord.key == key,
                )
            )
            == 1
        )


async def test_concurrent_business_retry_creates_one_business(database: Database) -> None:
    user = await _persist_user(database)
    app = _app_using_database(database)
    key = f"create-concurrent-{uuid4()}"

    first, second = await asyncio.gather(
        _post_business(app, user_id=user.id, key=key),
        _post_business(app, user_id=user.id, key=key),
    )
    await app.state.database.dispose()

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json() == second.json()

    async with database.transaction() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(IdempotencyKeyRecord)
                .where(
                    IdempotencyKeyRecord.actor_user_id == user.id,
                    IdempotencyKeyRecord.key == key,
                )
            )
            == 1
        )


async def test_bootstrap_database_failure_rolls_back_every_record(database: Database) -> None:
    missing_user_id = uuid4()
    business_name = f"Rollback {uuid4()}"
    key = f"create-rollback-{uuid4()}"
    app = _app_using_database(database)

    response = await _post_business(
        app,
        user_id=missing_user_id,
        key=key,
        name=business_name,
        raise_app_exceptions=False,
    )
    await app.state.database.dispose()

    assert response.status_code == 500
    async with database.transaction() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(BusinessRecord)
                .where(BusinessRecord.name == business_name)
            )
            == 0
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(MembershipRecord)
                .where(MembershipRecord.user_id == missing_user_id)
            )
            == 0
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(AuditEventRecord)
                .where(AuditEventRecord.actor_user_id == missing_user_id)
            )
            == 0
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(OutboxEventRecord)
                .where(
                    OutboxEventRecord.payload["owner_user_id"].as_string() == str(missing_user_id)
                )
            )
            == 0
        )
        assert (
            await session.scalar(
                select(func.count())
                .select_from(IdempotencyKeyRecord)
                .where(
                    IdempotencyKeyRecord.actor_user_id == missing_user_id,
                    IdempotencyKeyRecord.key == key,
                )
            )
            == 0
        )


async def test_business_create_validates_currency_timezone_and_retry_header(
    database: Database,
) -> None:
    user = await _persist_user(database)
    app = _app_using_database(database)

    invalid_currency = await _post_business(
        app,
        user_id=user.id,
        key=f"currency-{uuid4()}",
        currency="USD",
    )
    invalid_timezone = await _post_business(
        app,
        user_id=user.id,
        key=f"timezone-{uuid4()}",
        timezone="Mars/Olympus_Mons",
    )
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        missing_key = await client.post(
            "/api/v1/businesses",
            headers={"X-Development-User-Id": str(user.id)},
            json={
                "name": "Sin llave",
                "operating_mode": "SOLO",
                "currency": "PEN",
                "timezone": "America/Lima",
            },
        )
    await app.state.database.dispose()

    assert invalid_currency.status_code == 422
    assert invalid_timezone.status_code == 422
    assert missing_key.status_code == 422
    assert missing_key.json()["application_code"] == "idempotency_key_required"
