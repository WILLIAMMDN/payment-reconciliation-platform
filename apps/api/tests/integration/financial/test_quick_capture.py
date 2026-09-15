"""Capture V2 integration coverage for standalone digital Payment declarations."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.application.ports import VerifiedObject
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord, PaymentRecord
from recon_api.modules.payments.presentation.router import get_storage

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


class FakeStorage:
    """Private storage boundary fake; no image bytes enter PostgreSQL or the audit log."""

    def generate_presigned_upload_url(
        self, *, storage_key: str, mime_type: str, expires_in_seconds: int
    ) -> tuple[str, dict[str, str]]:
        return f"https://private.invalid/{storage_key}", {"Content-Type": mime_type}

    async def verify_object_and_compute_sha256(
        self,
        *,
        storage_key: str,
        expected_size_bytes: int,
        expected_mime_type: str,
        expected_sha256: str,
    ) -> VerifiedObject:
        return VerifiedObject(
            size_bytes=expected_size_bytes,
            mime_type=expected_mime_type,
            sha256=expected_sha256,
            etag=f"etag-{storage_key}",
        )

    async def promote_staging_object(
        self, *, staging_key: str, final_key: str, source_etag: str | None = None
    ) -> None:
        return None


@dataclass(frozen=True, slots=True)
class QuickCaptureEnv:
    user: UserRecord
    business: BusinessRecord


async def _create_env(session: AsyncSession, *, name: str) -> QuickCaptureEnv:
    user = UserRecord()
    business = BusinessRecord(
        name=name,
        currency="PEN",
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY,
    )
    session.add_all([user, business])
    await session.flush()
    session.add(
        MembershipRecord(
            business_id=business.id,
            user_id=user.id,
            role=BusinessRole.OWNER,
        )
    )
    await session.flush()
    return QuickCaptureEnv(user=user, business=business)


def _app_using_session(session: AsyncSession, storage: FakeStorage | None = None) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    if storage is not None:
        app.dependency_overrides[get_storage] = lambda: storage
    return app


def _headers(env: QuickCaptureEnv, *, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "X-Request-Id": f"request-{env.business.id.hex[:12]}",
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _payload(
    *,
    client_capture_id: UUID | None = None,
    method: str = "YAPE",
    amount: str = "12.30",
    occurred_at: str = "2026-09-15T15:30:00Z",
) -> dict[str, str]:
    return {
        "client_capture_id": str(client_capture_id or uuid4()),
        "method": method,
        "amount": amount,
        "currency": "PEN",
        "occurred_at": occurred_at,
    }


@pytest.mark.parametrize("method", ["YAPE", "PLIN"])
async def test_quick_capture_succeeds_without_sale_or_shift(
    business_session: AsyncSession, method: str
) -> None:
    env = await _create_env(business_session, name=f"Quick {method}")
    app = _app_using_session(business_session)
    payload = _payload(method=method)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            "/api/v1/payments/quick-capture",
            json=payload,
            headers=_headers(env, key=f"quick-{uuid4()}"),
        )
        detail = await client.get(
            f"/api/v1/payments/{response.json()['id']}", headers=_headers(env)
        )
        history = await client.get(
            "/api/v1/payments",
            params={"source": "QUICK_CAPTURE", "method": method},
            headers=_headers(env),
        )

    assert response.status_code == 201
    body = response.json()
    assert body["source"] == "QUICK_CAPTURE"
    assert body["client_capture_id"] == payload["client_capture_id"]
    assert body["shift_id"] is None
    assert body["allocation"] is None
    assert body["method"] == method
    assert body["amount"] == "12.30"
    assert body["verification_status"] == "RECORDED"
    assert body["evidence_status"] == "PENDING_UPLOAD"
    assert detail.status_code == 200 and detail.json() == body
    assert history.status_code == 200 and history.json() == [body]


async def test_quick_capture_rejects_cash_and_invalid_money(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Quick Validation")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        cash = await client.post(
            "/api/v1/payments/quick-capture",
            json=_payload(method="CASH"),
            headers=_headers(env, key=f"cash-{uuid4()}"),
        )
        invalid_money = await client.post(
            "/api/v1/payments/quick-capture",
            json=_payload(amount="0.001"),
            headers=_headers(env, key=f"money-{uuid4()}"),
        )
        zero = await client.post(
            "/api/v1/payments/quick-capture",
            json=_payload(amount="0.00"),
            headers=_headers(env, key=f"zero-{uuid4()}"),
        )

    assert cash.status_code == 422
    assert cash.json()["application_code"] == "standalone_cash_not_allowed"
    assert invalid_money.status_code == 422
    assert zero.status_code == 422


async def test_quick_capture_retry_is_one_financial_fact(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Quick Idempotency")
    app = _app_using_session(business_session)
    key = f"quick-idem-{uuid4()}"
    payload = _payload(client_capture_id=uuid4(), amount="10.10")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first = await client.post(
            "/api/v1/payments/quick-capture",
            json=payload,
            headers=_headers(env, key=key),
        )
        replay = await client.post(
            "/api/v1/payments/quick-capture",
            json=payload,
            headers=_headers(env, key=key),
        )
        correlated_retry = await client.post(
            "/api/v1/payments/quick-capture",
            json=payload,
            headers=_headers(env, key=f"second-key-{uuid4()}"),
        )
        conflict = await client.post(
            "/api/v1/payments/quick-capture",
            json={**payload, "amount": "10.11"},
            headers=_headers(env, key=key),
        )
        capture_conflict = await client.post(
            "/api/v1/payments/quick-capture",
            json={**payload, "amount": "10.11"},
            headers=_headers(env, key=f"different-key-{uuid4()}"),
        )

    assert first.status_code == replay.status_code == 201
    assert replay.json() == first.json()
    assert correlated_retry.status_code == 201
    assert correlated_retry.json() == first.json()
    assert conflict.status_code == 409
    assert conflict.json()["application_code"] == "idempotency_conflict"
    assert capture_conflict.status_code == 409
    assert capture_conflict.json()["application_code"] == "client_capture_conflict"
    count = await business_session.scalar(
        select(func.count())
        .select_from(PaymentRecord)
        .where(PaymentRecord.business_id == env.business.id)
    )
    assert count == 1
    payment_id = UUID(first.json()["id"])
    audit = await business_session.scalar(
        select(AuditEventRecord).where(
            AuditEventRecord.business_id == env.business.id,
            AuditEventRecord.entity_id == payment_id,
            AuditEventRecord.action == "DIGITAL_PAYMENT_QUICK_CAPTURE_RECORDED",
        )
    )
    outbox = await business_session.scalar(
        select(OutboxEventRecord).where(
            OutboxEventRecord.business_id == env.business.id,
            OutboxEventRecord.aggregate_id == payment_id,
            OutboxEventRecord.event_type == "DIGITAL_PAYMENT_QUICK_CAPTURE_RECORDED",
        )
    )
    assert audit is not None and audit.actor_user_id == env.user.id
    assert audit.request_id == f"request-{env.business.id.hex[:12]}"
    assert outbox is not None


async def test_quick_capture_is_tenant_scoped(
    business_session: AsyncSession,
) -> None:
    env_a = await _create_env(business_session, name="Quick Tenant A")
    env_b = await _create_env(business_session, name="Quick Tenant B")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        created = await client.post(
            "/api/v1/payments/quick-capture",
            json=_payload(),
            headers=_headers(env_a, key=f"tenant-a-{uuid4()}"),
        )
        cross_tenant = await client.get(
            f"/api/v1/payments/{created.json()['id']}",
            headers=_headers(env_b),
        )
        no_membership = await client.post(
            "/api/v1/payments/quick-capture",
            json=_payload(),
            headers={
                "X-Business-Id": str(env_a.business.id),
                "X-Development-User-Id": str(env_b.user.id),
                "Idempotency-Key": f"denied-{uuid4()}",
            },
        )

    assert cross_tenant.status_code == 404
    assert cross_tenant.json()["application_code"] == "payment_not_found"
    assert no_membership.status_code == 403
    assert no_membership.json()["application_code"] == "business_access_denied"


async def test_quick_capture_reuses_secure_evidence_and_duplicate_pipeline(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Quick Evidence")
    storage = FakeStorage()
    app = _app_using_session(business_session, storage)
    sha256 = "a" * 64

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment_ids: list[str] = []
        for index in range(2):
            payment_response = await client.post(
                "/api/v1/payments/quick-capture",
                json=_payload(occurred_at=f"2026-09-15T15:3{index}:00Z"),
                headers=_headers(env, key=f"payment-{uuid4()}"),
            )
            payment_id = payment_response.json()["id"]
            payment_ids.append(payment_id)
            intent = await client.post(
                f"/api/v1/payments/{payment_id}/evidence/upload-intent",
                json={"mime_type": "image/png", "size_bytes": 68, "capture_source": "CAMERA"},
                headers=_headers(env),
            )
            assert intent.status_code == 201
            finalized = await client.post(
                f"/api/v1/payments/{payment_id}/evidence",
                json={
                    "storage_key": intent.json()["storage_key"],
                    "sha256": sha256,
                    "mime_type": "image/png",
                    "size_bytes": 68,
                    "evidence_type": "PAYMENT_RECEIPT",
                    "capture_source": "CAMERA",
                    "captured_at": "2026-09-15T15:30:00Z",
                },
                headers=_headers(env, key=f"evidence-{uuid4()}"),
            )
            assert finalized.status_code == 201

        first_detail = await client.get(
            f"/api/v1/payments/{payment_ids[0]}", headers=_headers(env)
        )
        candidates = await client.get(
            f"/api/v1/payments/{payment_ids[0]}/duplicate-candidates",
            headers=_headers(env),
        )

    assert first_detail.status_code == 200
    assert first_detail.json()["evidence_count"] == 1
    assert first_detail.json()["evidence_status"] == "UPLOADED"
    assert first_detail.json()["duplicate_status"] == "POSSIBLE_DUPLICATE"
    assert candidates.status_code == 200
    assert candidates.json()[0]["related_payment_id"] == payment_ids[1]
    assert candidates.json()[0]["signals"] == ["IDENTICAL_EVIDENCE_SHA"]
    evidence_count = await business_session.scalar(
        select(func.count())
        .select_from(PaymentEvidenceRecord)
        .where(PaymentEvidenceRecord.business_id == env.business.id)
    )
    assert evidence_count == 2


async def test_digital_summary_counts_each_valid_declaration_once(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Quick Summary")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment_ids: list[UUID] = []
        for method, amount in (("YAPE", "10.10"), ("PLIN", "20.20")):
            response = await client.post(
                "/api/v1/payments/quick-capture",
                json=_payload(method=method, amount=amount),
                headers=_headers(env, key=f"summary-{uuid4()}"),
            )
            assert response.status_code == 201
            payment_ids.append(UUID(response.json()["id"]))
        summary = await client.get(
            "/api/v1/payments/digital-summary",
            params={
                "period_start": "2026-09-15T00:00:00Z",
                "period_end": "2026-09-16T00:00:00Z",
            },
            headers=_headers(env),
        )

    assert summary.status_code == 200
    body: dict[str, Any] = summary.json()
    assert body["count"] == 2
    assert body["total_amount"] == "30.30"
    assert body["exceptions"]["pending_evidence"] == 2
    assert {item["method"]: item["total_amount"] for item in body["by_method"]} == {
        "YAPE": "10.10",
        "PLIN": "20.20",
        "BANK_TRANSFER": "0.00",
    }
    assert body["by_day"] == [
        {
            "day": "2026-09-15",
            "count": 2,
            "total_amount": "30.30",
            "by_method": body["by_method"],
        }
    ]

    confirmed_duplicate = await business_session.get(PaymentRecord, payment_ids[0])
    assert confirmed_duplicate is not None
    confirmed_duplicate.duplicate_status = "CONFIRMED_DUPLICATE"
    await business_session.flush()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        after_confirmation = await client.get(
            "/api/v1/payments/digital-summary",
            params={
                "period_start": "2026-09-15T00:00:00Z",
                "period_end": "2026-09-16T00:00:00Z",
            },
            headers=_headers(env),
        )
    assert after_confirmation.status_code == 200
    assert after_confirmation.json()["count"] == 1
    assert after_confirmation.json()["total_amount"] == "20.20"
