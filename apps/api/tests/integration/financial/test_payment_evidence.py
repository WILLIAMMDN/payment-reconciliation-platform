"""Integration tests for payment evidence ingestion with real MinIO and PostgreSQL."""

import hashlib
from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID, uuid4

import httpx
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
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

# 1x1 transparent PNG fixture bytes
TINY_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02"
    b"\xfe\xdc\xccY\xe7\x00\x00\x00\x00IEND\xaeB`\x82"
)
TINY_PNG_SHA256 = hashlib.sha256(TINY_PNG_BYTES).hexdigest()
TINY_PNG_SIZE = len(TINY_PNG_BYTES)


@dataclass(frozen=True, slots=True)
class EvidenceEnv:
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
) -> EvidenceEnv:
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
    return EvidenceEnv(user, business, branch, register, shift)


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


async def _create_payment(
    client: AsyncClient,
    env: EvidenceEnv,
    *,
    method: str = "YAPE",
    amount: str = "50.00",
) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "Idempotency-Key": f"sale-{uuid4().hex}",
    }
    sale_res = await client.post(
        "/api/v1/sales",
        json={
            "branch_id": str(env.branch.id),
            "register_id": str(env.register.id),
            "shift_id": str(env.shift.id),
            "sale_number": f"V-{uuid4().hex[:8]}",
            "total_amount": amount,
            "currency": "PEN",
        },
        headers=headers,
    )
    assert sale_res.status_code == 201
    sale = sale_res.json()

    headers["Idempotency-Key"] = f"pay-{uuid4().hex}"
    pay_res = await client.post(
        "/api/v1/payments",
        json={
            "sale_id": sale["id"],
            "method": method,
            "amount": amount,
            "currency": "PEN",
        },
        headers=headers,
    )
    assert pay_res.status_code == 201
    return pay_res.json()  # type: ignore[no-any-return]


async def test_full_evidence_presigned_upload_flow_with_minio(
    business_session: AsyncSession,
) -> None:
    """Full realistic flow: upload intent -> direct PUT to MinIO -> finalize -> verification."""
    env = await _create_env(business_session, name="Evidence MinIO Flow")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Request upload intent
        intent_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert intent_res.status_code == 201
        intent_data = intent_res.json()
        storage_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        assert storage_key.startswith(f"business/{env.business.id}/evidence/")

        # 2. Upload real image fixture directly to MinIO via presigned URL
        async with httpx.AsyncClient() as http_client:
            put_res = await http_client.put(
                upload_url,
                content=TINY_PNG_BYTES,
                headers={"Content-Type": "image/png"},
            )
            assert put_res.status_code == 200

        # 3. Finalize evidence
        finalize_headers = {
            **headers,
            "Idempotency-Key": f"finalize-{uuid4().hex}",
        }
        finalize_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": storage_key,
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "CAMERA",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=finalize_headers,
        )
        assert finalize_res.status_code == 201
        evidence = finalize_res.json()
        assert evidence["status"] == "UPLOADED"
        assert evidence["storage_key"] == storage_key
        assert evidence["sha256"] == TINY_PNG_SHA256
        assert evidence["payment_id"] == payment_id
        assert evidence["evidence_type"] == "PAYMENT_RECEIPT"

        # 4. Verify DB persistence
        evidence_id = UUID(evidence["id"])
        evidence_row = await business_session.scalar(
            select(PaymentEvidenceRecord).where(PaymentEvidenceRecord.id == evidence_id)
        )
        assert evidence_row is not None
        assert evidence_row.status == "UPLOADED"
        assert evidence_row.sha256 == TINY_PNG_SHA256
        assert evidence_row.size_bytes == TINY_PNG_SIZE

        # 5. Verify AuditEvent
        audit = await business_session.scalar(
            select(AuditEventRecord).where(
                AuditEventRecord.entity_id == evidence_id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_UPLOADED",
            )
        )
        assert audit is not None

        # 6. Verify OutboxEvent
        outbox = await business_session.scalar(
            select(OutboxEventRecord).where(
                OutboxEventRecord.aggregate_id == evidence_id,
                OutboxEventRecord.event_type == "evidence.uploaded",
            )
        )
        assert outbox is not None
        assert outbox.payload["evidence_id"] == str(evidence_id)
        assert outbox.payload["payment_id"] == payment_id
        assert outbox.payload["business_id"] == str(env.business.id)
        assert outbox.payload["storage_key"] == storage_key


async def test_evidence_not_allowed_for_cash(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Evidence Cash Check")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        cash_payment = await _create_payment(client, env, method="CASH", amount="25.00")
        payment_id = cash_payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # Intent must fail for CASH with 409
        res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/jpeg",
                "size_bytes": 1000,
                "capture_source": "FILE",
            },
            headers=headers,
        )
        assert res.status_code == 409
        assert res.json()["application_code"] == "evidence_not_allowed_for_cash"

        # Finalize must also fail for CASH with 409
        res_fin = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": f"business/{env.business.id}/evidence/{uuid4()}",
                "sha256": "a" * 64,
                "mime_type": "image/jpeg",
                "size_bytes": 1000,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers={**headers, "Idempotency-Key": f"fin-cash-{uuid4().hex}"},
        )
        assert res_fin.status_code == 409
        assert res_fin.json()["application_code"] == "evidence_not_allowed_for_cash"


async def test_evidence_validation_rejects_wrong_mime_and_large_size(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Evidence Validation")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="PLIN", amount="30.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # Unsupported mime (e.g. application/pdf)
        res_pdf = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "application/pdf",
                "size_bytes": 5000,
                "capture_source": "FILE",
            },
            headers=headers,
        )
        assert res_pdf.status_code == 422
        assert res_pdf.json()["application_code"] == "invalid_mime_type"

        # Too large (>10 MiB)
        res_large = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/jpeg",
                "size_bytes": 10485761,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert res_large.status_code == 422
        assert res_large.json()["application_code"] == "evidence_payload_too_large"


async def test_evidence_finalize_security_and_mismatch_checks(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Evidence Security")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="BANK_TRANSFER", amount="100.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
            "Idempotency-Key": f"key-sec-{uuid4().hex}",
        }

        # 1. Fake / cross-tenant storage key
        res_fake_key = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": f"business/{uuid4()}/evidence/{uuid4()}",
                "sha256": "a" * 64,
                "mime_type": "image/jpeg",
                "size_bytes": 1000,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=headers,
        )
        assert res_fake_key.status_code == 422
        assert res_fake_key.json()["application_code"] == "invalid_storage_key"

        # 2. Nonexistent object in storage
        valid_prefix_key = f"business/{env.business.id}/evidence/{uuid4()}"
        res_nonexistent = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": valid_prefix_key,
                "sha256": "a" * 64,
                "mime_type": "image/jpeg",
                "size_bytes": 1000,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=headers,
        )
        assert res_nonexistent.status_code == 422
        assert res_nonexistent.json()["application_code"] == "evidence_object_not_found"

        # 3. Upload object, then send wrong SHA-256
        intent_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "capture_source": "FILE",
            },
            headers={
                "X-Business-Id": str(env.business.id),
                "X-Development-User-Id": str(env.user.id),
            },
        )
        assert intent_res.status_code == 201
        up_data = intent_res.json()

        async with httpx.AsyncClient() as http_client:
            await http_client.put(
                up_data["upload_url"],
                content=TINY_PNG_BYTES,
                headers={"Content-Type": "image/png"},
            )

        wrong_hash = "0" * 64
        res_wrong_hash = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": up_data["storage_key"],
                "sha256": wrong_hash,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=headers,
        )
        assert res_wrong_hash.status_code == 422
        assert res_wrong_hash.json()["application_code"] == "evidence_verification_failed"

        # 4. Wrong size
        res_wrong_size = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": up_data["storage_key"],
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE + 50,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=headers,
        )
        assert res_wrong_size.status_code == 422
        assert res_wrong_size.json()["application_code"] == "evidence_verification_failed"


async def test_evidence_finalize_idempotency_replay_and_conflict(
    business_session: AsyncSession,
) -> None:
    env = await _create_env(business_session, name="Evidence Idempotency")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # Upload object to MinIO
        intent_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        up_data = intent_res.json()
        async with httpx.AsyncClient() as http_client:
            await http_client.put(
                up_data["upload_url"],
                content=TINY_PNG_BYTES,
                headers={"Content-Type": "image/png"},
            )

        idem_key = f"finalize-idemp-{uuid4().hex}"
        finalize_body = {
            "storage_key": up_data["storage_key"],
            "sha256": TINY_PNG_SHA256,
            "mime_type": "image/png",
            "size_bytes": TINY_PNG_SIZE,
            "evidence_type": "PAYMENT_RECEIPT",
            "capture_source": "CAMERA",
            "captured_at": "2026-09-09T20:00:00Z",
        }

        # First finalize -> 201
        res1 = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json=finalize_body,
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert res1.status_code == 201
        data1 = res1.json()

        # Replay with same key -> 201 identical response
        res2 = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json=finalize_body,
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert res2.status_code == 201
        assert res2.json() == data1

        # Same key with different payload -> 409 Conflict
        res3 = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={**finalize_body, "capture_source": "FILE"},
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert res3.status_code == 409
        assert res3.json()["application_code"] == "idempotency_conflict"


async def test_cross_business_payment_evidence_access_is_not_found(
    business_session: AsyncSession,
) -> None:
    env_a = await _create_env(business_session, name="Tenant Evidence A")
    env_b = await _create_env(business_session, name="Tenant Evidence B")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment_a = await _create_payment(client, env_a, method="YAPE", amount="50.00")

        # Tenant B requests upload-intent for Tenant A's payment -> 404
        headers_b = {
            "X-Business-Id": str(env_b.business.id),
            "X-Development-User-Id": str(env_b.user.id),
        }
        res_intent = await client.post(
            f"/api/v1/payments/{payment_a['id']}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": 100,
                "capture_source": "CAMERA",
            },
            headers=headers_b,
        )
        assert res_intent.status_code == 404
        assert res_intent.json()["application_code"] == "payment_not_found"

        # Tenant B tries to finalize evidence for Tenant A's payment -> 404
        res_fin = await client.post(
            f"/api/v1/payments/{payment_a['id']}/evidence",
            json={
                "storage_key": f"business/{env_b.business.id}/evidence/{uuid4()}",
                "sha256": "b" * 64,
                "mime_type": "image/png",
                "size_bytes": 100,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "CAMERA",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers={**headers_b, "Idempotency-Key": f"key-cross-fin-{uuid4().hex}"},
        )
        assert res_fin.status_code == 404
        assert res_fin.json()["application_code"] == "payment_not_found"
