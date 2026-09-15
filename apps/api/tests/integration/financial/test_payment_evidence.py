"""Integration tests for payment evidence ingestion with real MinIO and PostgreSQL."""

import asyncio
import hashlib
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import boto3
import httpx
import pytest
from botocore.client import Config
from botocore.exceptions import ClientError
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import BigInteger, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings, get_settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord
from recon_api.modules.payments.infrastructure.repositories import SqlAlchemyPaymentRepository
from recon_api.modules.payments.infrastructure.storage import S3CompatibleStorageAdapter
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
    settings = Settings(environment=Environment.TEST, s3_auto_provision=True)
    app = create_app(settings)

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    app.dependency_overrides[get_settings] = lambda: settings
    return app


@pytest.fixture(autouse=True, scope="module")
def ensure_minio_bucket() -> None:
    if os.getenv("RUN_DATABASE_INTEGRATION_TESTS") != "1":
        pytest.skip(
            "set RUN_DATABASE_INTEGRATION_TESTS=1 to run PostgreSQL and MinIO integration tests"
        )
    settings = Settings(environment=Environment.TEST, s3_auto_provision=True)
    adapter = S3CompatibleStorageAdapter(
        endpoint_url=settings.s3_endpoint_url,
        region=settings.s3_region,
        bucket=settings.s3_bucket,
        access_key=settings.s3_access_key,
        secret_key=settings.s3_secret_key,
    )
    adapter.provision_storage(allowed_origins=settings.cors_allowed_origins)


async def _create_payment(
    client: AsyncClient,
    env: EvidenceEnv,
    *,
    method: str = "YAPE",
    amount: str = "50.00",
) -> dict[str, Any]:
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


async def _upload_to_storage(
    upload_url: str,
    upload_fields: dict[str, str],
    content: bytes,
    mime_type: str = "image/png",
    filename: str = "evidence.png",
) -> httpx.Response:
    """Upload directly to MinIO using presigned POST multipart/form-data."""
    async with httpx.AsyncClient() as http_client:
        files = {"file": (filename, content, mime_type)}
        return await http_client.post(upload_url, data=upload_fields, files=files)


async def test_full_evidence_presigned_upload_flow_with_minio(
    business_session: AsyncSession,
) -> None:
    """Full realistic flow: upload intent -> direct POST to MinIO -> finalize -> verification."""
    env = await _create_env(business_session, name="Evidence MinIO Flow")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Request upload intent (returns payment-bound staging key & presigned POST)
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
        staging_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        upload_fields = intent_data["upload_fields"]
        assert staging_key.startswith(f"business/{env.business.id}/payments/{payment_id}/staging/")

        # 2. Upload real image fixture directly to MinIO via presigned POST
        post_res = await _upload_to_storage(
            upload_url, upload_fields, TINY_PNG_BYTES, mime_type="image/png"
        )
        assert post_res.status_code in (200, 204)

        # 3. Finalize evidence
        finalize_headers = {
            **headers,
            "Idempotency-Key": f"finalize-{uuid4().hex}",
        }
        finalize_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": staging_key,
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
        # Server promotes to final immutable key under payments/{payment_id}/evidence/
        final_key = evidence["storage_key"]
        assert final_key.startswith(f"business/{env.business.id}/payments/{payment_id}/evidence/")
        assert final_key != staging_key
        assert final_key == staging_key.replace("/staging/", "/evidence/")
        assert evidence["sha256"] == TINY_PNG_SHA256
        assert evidence["payment_id"] == payment_id
        assert evidence["evidence_type"] == "PAYMENT_RECEIPT"

        # Verify staging object is still retained in storage (deferred cleanup for retry safety)
        settings = Settings(environment=Environment.TEST)
        s3_client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        staging_head = s3_client.head_object(Bucket=settings.s3_bucket, Key=staging_key)
        assert staging_head["ContentLength"] == TINY_PNG_SIZE

        # 4. Verify DB persistence
        evidence_id = UUID(evidence["id"])
        evidence_row = await business_session.scalar(
            select(PaymentEvidenceRecord).where(PaymentEvidenceRecord.id == evidence_id)
        )
        assert evidence_row is not None
        assert evidence_row.status == "UPLOADED"
        assert evidence_row.storage_key == final_key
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
        assert audit.after_json["storage_key"] == final_key

        # 6. Finalization must not enqueue the retired Render OCR pipeline.
        outbox = await business_session.scalar(
            select(OutboxEventRecord).where(
                OutboxEventRecord.aggregate_id == evidence_id,
                OutboxEventRecord.event_type == "evidence.uploaded",
            )
        )
        assert outbox is None

        # 7. Operational reads required by the Sale and Payment detail screens.
        payment_read = await client.get(f"/api/v1/payments/{payment_id}", headers=headers)
        sale_payments = await client.get(
            f"/api/v1/sales/{payment['allocation']['sale_id']}/payments",
            headers=headers,
        )
        evidence_read = await client.get(
            f"/api/v1/payments/{payment_id}/evidence",
            headers=headers,
        )
        assert payment_read.status_code == 200
        assert payment_read.json() == {
            **payment,
            "evidence_status": "UPLOADED",
            "evidence_count": 1,
        }
        assert sale_payments.status_code == 200
        assert sale_payments.json() == [
            {
                **payment,
                "evidence_status": "UPLOADED",
                "evidence_count": 1,
            }
        ]
        assert evidence_read.status_code == 200
        assert evidence_read.json() == [evidence]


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
        res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/jpeg",
                "size_bytes": 1024,
                "capture_source": "FILE",
            },
            headers=headers,
        )
        assert res.status_code == 409
        assert res.json()["application_code"] == "evidence_not_allowed_for_cash"

        staging_key = f"business/{env.business.id}/payments/{payment_id}/staging/{uuid4()}"
        finalize_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": staging_key,
                "sha256": "a" * 64,
                "mime_type": "image/jpeg",
                "size_bytes": 1024,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "FILE",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers={**headers, "Idempotency-Key": f"fin-{uuid4().hex}"},
        )
        assert finalize_res.status_code == 409
        assert finalize_res.json()["application_code"] == "evidence_not_allowed_for_cash"


async def test_evidence_payload_validation(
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

        # Unsupported MIME
        res_mime = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "application/pdf",
                "size_bytes": 1024,
                "capture_source": "FILE",
            },
            headers=headers,
        )
        assert res_mime.status_code == 422
        assert res_mime.json()["application_code"] == "invalid_mime_type"

        # Payload exceeds 10 MiB limit
        res_size = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/jpeg",
                "size_bytes": 11 * 1024 * 1024,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert res_size.status_code == 422
        assert res_size.json()["application_code"] == "evidence_payload_too_large"


async def test_evidence_security_and_storage_mismatch_rejections(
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
                "storage_key": f"business/{uuid4()}/payments/{payment_id}/staging/{uuid4()}",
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
        valid_prefix_key = f"business/{env.business.id}/payments/{payment_id}/staging/{uuid4()}"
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

        await _upload_to_storage(
            up_data["upload_url"],
            up_data["upload_fields"],
            TINY_PNG_BYTES,
            mime_type="image/png",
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


async def test_evidence_finalize_idempotency_exact_replay(
    business_session: AsyncSession,
) -> None:
    """Exact replay: same business, key, target, actor, and canonical payload returns exact 201."""
    env = await _create_env(business_session, name="Evidence Exact Replay")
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
        await _upload_to_storage(
            up_data["upload_url"],
            up_data["upload_fields"],
            TINY_PNG_BYTES,
            mime_type="image/png",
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

        # Replay with same key and exact same payload -> 201 identical response
        res2 = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json=finalize_body,
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert res2.status_code == 201
        assert res2.json() == data1


async def test_evidence_finalize_captured_at_mutation_yields_409_conflict(
    business_session: AsyncSession,
) -> None:
    """Requirement 1: mutating captured_at on the same Idempotency-Key raises 409 conflict."""
    env = await _create_env(business_session, name="Evidence CapturedAt Conflict")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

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
        await _upload_to_storage(
            up_data["upload_url"],
            up_data["upload_fields"],
            TINY_PNG_BYTES,
            mime_type="image/png",
        )

        idem_key = f"finalize-conflict-{uuid4().hex}"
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

        # Same key with mutated captured_at -> 409 idempotency_conflict
        res2 = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={**finalize_body, "captured_at": "2026-09-09T20:05:00Z"},
            headers={**headers, "Idempotency-Key": idem_key},
        )
        assert res2.status_code == 409
        assert res2.json()["application_code"] == "idempotency_conflict"


async def test_payment_a_key_rejected_on_payment_b(
    business_session: AsyncSession,
) -> None:
    """Requirement 8: upload intent for Payment A cannot be finalized against Payment B."""
    env = await _create_env(business_session, name="Cross Payment A vs B")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Create Payment A and Payment B
        payment_a = await _create_payment(client, env, method="YAPE", amount="30.00")
        payment_b = await _create_payment(client, env, method="PLIN", amount="40.00")
        payment_a_id = payment_a["id"]
        payment_b_id = payment_b["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Request upload intent for Payment A
        intent_res = await client.post(
            f"/api/v1/payments/{payment_a_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert intent_res.status_code == 201
        intent_a = intent_res.json()
        storage_key_a = intent_a["storage_key"]

        # 2. Real upload for Payment A
        await _upload_to_storage(
            intent_a["upload_url"],
            intent_a["upload_fields"],
            TINY_PNG_BYTES,
            mime_type="image/png",
        )

        # 3. Attempt to finalize against Payment B using object/key of A
        attempt_idempotency_key = f"attempt-b-{uuid4().hex}"
        finalize_res = await client.post(
            f"/api/v1/payments/{payment_b_id}/evidence",
            json={
                "storage_key": storage_key_a,
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "CAMERA",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers={**headers, "Idempotency-Key": attempt_idempotency_key},
        )
        assert finalize_res.status_code == 422
        assert finalize_res.json()["application_code"] == "invalid_storage_key"

        # 4. Strict DB assertions: 0 Evidence for B, 0 AuditEvent, 0 Outbox, 0 Idempotency claim
        ev_count_b = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceRecord)
            .where(PaymentEvidenceRecord.payment_id == UUID(payment_b_id))
        )
        assert ev_count_b == 0

        audit_count = await business_session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.entity_type == "PaymentEvidence",
                AuditEventRecord.action == "PAYMENT_EVIDENCE_UPLOADED",
                AuditEventRecord.request_id == finalize_res.headers.get("x-request-id", ""),
            )
        )
        assert audit_count == 0

        outbox_count = await business_session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.event_type == "evidence.uploaded",
                OutboxEventRecord.payload["payment_id"].as_string() == payment_b_id,
            )
        )
        assert outbox_count == 0

        idem_claim = await business_session.scalar(
            select(IdempotencyKeyRecord).where(
                IdempotencyKeyRecord.business_id == env.business.id,
                IdempotencyKeyRecord.key == attempt_idempotency_key,
            )
        )
        assert idem_claim is None


async def test_storage_key_uniqueness(
    business_session: AsyncSession,
) -> None:
    """Requirement 4: UNIQUE(business_id, storage_key) is enforced in database."""
    env = await _create_env(business_session, name="Storage Key Uniqueness")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment1 = await _create_payment(client, env, method="YAPE", amount="20.00")
        payment2 = await _create_payment(client, env, method="PLIN", amount="20.00")

        shared_key = f"business/{env.business.id}/payments/{payment1['id']}/evidence/{uuid4()}"

        from datetime import UTC, datetime

        now_dt = datetime.now(UTC)

        rec1 = PaymentEvidenceRecord(
            id=uuid4(),
            business_id=env.business.id,
            payment_id=UUID(payment1["id"]),
            storage_key=shared_key,
            sha256=TINY_PNG_SHA256,
            mime_type="image/png",
            size_bytes=TINY_PNG_SIZE,
            evidence_type="PAYMENT_RECEIPT",
            capture_source="CAMERA",
            status="UPLOADED",
            captured_at=now_dt,
            created_at=now_dt,
        )
        business_session.add(rec1)
        await business_session.flush()

        rec2 = PaymentEvidenceRecord(
            id=uuid4(),
            business_id=env.business.id,
            payment_id=UUID(payment2["id"]),
            storage_key=shared_key,  # Duplicate storage_key for same business
            sha256=TINY_PNG_SHA256,
            mime_type="image/png",
            size_bytes=TINY_PNG_SIZE,
            evidence_type="PAYMENT_RECEIPT",
            capture_source="CAMERA",
            status="UPLOADED",
            captured_at=now_dt,
            created_at=now_dt,
        )
        business_session.add(rec2)
        with pytest.raises(IntegrityError):
            await business_session.flush()


async def test_object_immutability_and_overwrite_prevention(
    business_session: AsyncSession,
) -> None:
    """Requirement 5 & 6: finalized evidence cannot be overwritten by previous upload capability."""
    env = await _create_env(business_session, name="Object Immutability Real MinIO")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Request intent and upload bytes A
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
        staging_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        upload_fields = intent_data["upload_fields"]

        await _upload_to_storage(upload_url, upload_fields, TINY_PNG_BYTES, mime_type="image/png")

        # 2. Finalize -> promotes staging to final immutable key
        finalize_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": staging_key,
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "CAMERA",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers={**headers, "Idempotency-Key": f"fin-immut-{uuid4().hex}"},
        )
        assert finalize_res.status_code == 201
        evidence = finalize_res.json()
        persisted_final_key = evidence["storage_key"]
        assert persisted_final_key != staging_key

        # 3. Attempt to overwrite using the old staging upload capability with corrupted bytes B
        bytes_b = b"CORRUPTED_TAMPERED_BYTES_B"
        await _upload_to_storage(upload_url, upload_fields, bytes_b, mime_type="image/png")

        # 4. Verify persisted object bytes at final server key are intact and match DB SHA-256
        settings = Settings(environment=Environment.TEST)
        s3_client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        get_res = s3_client.get_object(Bucket=settings.s3_bucket, Key=persisted_final_key)
        final_bytes = get_res["Body"].read()
        final_sha256 = hashlib.sha256(final_bytes).hexdigest()

        assert final_bytes == TINY_PNG_BYTES
        assert final_sha256 == TINY_PNG_SHA256
        assert final_sha256 == evidence["sha256"]


async def test_storage_size_boundary_enforcement(
    business_session: AsyncSession,
) -> None:
    """Requirement 7: uploads exceeding 10 MiB are rejected directly at MinIO storage boundary."""
    env = await _create_env(business_session, name="Storage Boundary Real MinIO")
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # Declare a small file to get presigned upload target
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

        # Attacker tries to upload 10 MiB + 1 KiB to MinIO
        oversized_bytes = b"0" * (10 * 1024 * 1024 + 1024)
        upload_res = await _upload_to_storage(
            intent_data["upload_url"],
            intent_data["upload_fields"],
            oversized_bytes,
            mime_type="image/png",
        )
        # MinIO enforces content-length-range: [1, 10485760] -> rejects with 400 Bad Request
        assert upload_res.status_code == 400


async def test_schema_parity_orm_migration() -> None:
    """Requirement 9: verify ORM PaymentEvidenceRecord.size_bytes is BigInteger."""
    col = PaymentEvidenceRecord.__table__.columns["size_bytes"]
    assert isinstance(col.type, BigInteger)

    table = PaymentEvidenceRecord.__table__
    constraint_names = {c.name for c in getattr(table, "constraints", ())}
    assert "uq_payment_evidence_business_id_storage_key" in constraint_names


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

        storage_key_b = f"business/{env_b.business.id}/payments/{payment_a['id']}/staging/{uuid4()}"
        res_fin = await client.post(
            f"/api/v1/payments/{payment_a['id']}/evidence",
            json={
                "storage_key": storage_key_b,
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


async def test_evidence_db_failure_retry_with_minio(
    business_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Requirement 4: force DB failure after copy before commit.

    Verify rollback and successful retry.
    """
    env = await _create_env(business_session, name="DB Failure Retry")
    app = _app_using_session(business_session)

    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test"
    ) as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Upload staging real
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
        staging_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        upload_fields = intent_data["upload_fields"]

        await _upload_to_storage(upload_url, upload_fields, TINY_PNG_BYTES, mime_type="image/png")

        # 2. Finalize starts, copy occurs, but force DB failure after copy and before commit
        idempotency_key = f"fin-retry-{uuid4().hex}"
        finalize_headers = {
            **headers,
            "Idempotency-Key": idempotency_key,
        }
        finalize_payload = {
            "storage_key": staging_key,
            "sha256": TINY_PNG_SHA256,
            "mime_type": "image/png",
            "size_bytes": TINY_PNG_SIZE,
            "evidence_type": "PAYMENT_RECEIPT",
            "capture_source": "CAMERA",
            "captured_at": "2026-09-09T20:00:00Z",
        }

        real_create_evidence = SqlAlchemyPaymentRepository.create_evidence
        fail_next_create = True

        async def faulty_create_evidence(self: SqlAlchemyPaymentRepository, evidence: Any) -> Any:
            nonlocal fail_next_create
            if fail_next_create:
                fail_next_create = False
                raise RuntimeError("Forced DB failure after S3 copy before commit")
            return await real_create_evidence(self, evidence)

        monkeypatch.setattr(SqlAlchemyPaymentRepository, "create_evidence", faulty_create_evidence)

        first_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json=finalize_payload,
            headers=finalize_headers,
        )
        assert first_res.status_code == 500

        # Verify DB rollback:
        # PaymentEvidence = 0, AuditEvent = 0, OutboxEvent = 0
        # and successful idempotency completion = 0
        pe_count = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == env.business.id,
                PaymentEvidenceRecord.payment_id == UUID(payment_id),
            )
        )
        audit_count = await business_session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == env.business.id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_UPLOADED",
            )
        )
        outbox_count = await business_session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.business_id == env.business.id,
                OutboxEventRecord.event_type == "evidence.uploaded",
            )
        )
        completed_idemp = await business_session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == env.business.id,
                IdempotencyKeyRecord.key == idempotency_key,
                IdempotencyKeyRecord.completed_at.is_not(None),
            )
        )
        assert pe_count == 0
        assert audit_count == 0
        assert outbox_count == 0
        assert completed_idemp == 0

        # Staging is still available in MinIO!
        settings = Settings(environment=Environment.TEST)
        s3_client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        staging_head = s3_client.head_object(Bucket=settings.s3_bucket, Key=staging_key)
        assert staging_head["ContentLength"] == TINY_PNG_SIZE

        # Retry SAME finalize command with SAME Idempotency-Key
        retry_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json=finalize_payload,
            headers=finalize_headers,
        )
        assert retry_res.status_code == 201
        retry_data = retry_res.json()
        assert retry_data["status"] == "UPLOADED"
        expected_final_key = staging_key.replace("/staging/", "/evidence/")
        assert retry_data["storage_key"] == expected_final_key

        # Exactly one final PaymentEvidence persisted
        final_pe_count = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == env.business.id,
                PaymentEvidenceRecord.payment_id == UUID(payment_id),
            )
        )
        assert final_pe_count == 1


async def test_concurrent_different_keys_same_staging(
    database: Database,
) -> None:
    """Requirement 5: two concurrent finalize commands with different keys.

    Targeting the same staging object.
    """
    async with database.transaction() as session:
        env = await _create_env(session, name="Concurrent Finalize")
        business_id = env.business.id
        user_id = env.user.id
        branch_id = env.branch.id
        register_id = env.register.id
        shift_id = env.shift.id

    settings = Settings(environment=Environment.TEST, s3_auto_provision=True)
    app = create_app(settings)
    app.state.database = database
    app.dependency_overrides[get_settings] = lambda: settings

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        headers = {
            "X-Business-Id": str(business_id),
            "X-Development-User-Id": str(user_id),
        }
        sale_res = await client.post(
            "/api/v1/sales",
            json={
                "branch_id": str(branch_id),
                "register_id": str(register_id),
                "shift_id": str(shift_id),
                "sale_number": f"V-{uuid4().hex[:8]}",
                "total_amount": "50.00",
                "currency": "PEN",
            },
            headers={**headers, "Idempotency-Key": f"sale-{uuid4().hex}"},
        )
        assert sale_res.status_code == 201
        sale = sale_res.json()

        pay_res = await client.post(
            "/api/v1/payments",
            json={
                "sale_id": sale["id"],
                "method": "YAPE",
                "amount": "50.00",
                "currency": "PEN",
            },
            headers={**headers, "Idempotency-Key": f"pay-{uuid4().hex}"},
        )
        assert pay_res.status_code == 201
        payment = pay_res.json()
        payment_id = payment["id"]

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
        staging_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        upload_fields = intent_data["upload_fields"]

        await _upload_to_storage(upload_url, upload_fields, TINY_PNG_BYTES, mime_type="image/png")

        payload = {
            "storage_key": staging_key,
            "sha256": TINY_PNG_SHA256,
            "mime_type": "image/png",
            "size_bytes": TINY_PNG_SIZE,
            "evidence_type": "PAYMENT_RECEIPT",
            "capture_source": "CAMERA",
            "captured_at": "2026-09-09T20:00:00Z",
        }

        async def send_finalize(key: str) -> httpx.Response:
            return await client.post(
                f"/api/v1/payments/{payment_id}/evidence",
                json=payload,
                headers={**headers, "Idempotency-Key": key},
            )

        res_a, res_b = await asyncio.gather(
            send_finalize(f"finalize-key-A-{uuid4().hex}"),
            send_finalize(f"finalize-key-B-{uuid4().hex}"),
        )

        statuses = {res_a.status_code, res_b.status_code}
        assert 201 in statuses
        assert 500 not in statuses
        assert 409 in statuses

        conflict_res = res_a if res_a.status_code == 409 else res_b
        assert conflict_res.json()["application_code"] == "evidence_already_finalized"

        success_res = res_a if res_a.status_code == 201 else res_b
        final_storage_key = success_res.json()["storage_key"]

        async with database.transaction() as session:
            evidences = (
                await session.scalars(
                    select(PaymentEvidenceRecord).where(
                        PaymentEvidenceRecord.business_id == business_id,
                        PaymentEvidenceRecord.payment_id == UUID(payment_id),
                    )
                )
            ).all()
            assert len(evidences) == 1
            assert evidences[0].storage_key == final_storage_key
            expected_final_key = staging_key.replace("/staging/", "/evidence/")
            assert evidences[0].storage_key == expected_final_key


async def test_storage_integrity_toctou_overwrite_race(
    business_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """TOCTOU storage integrity race test with real MinIO.

    Proves that if the staging object is overwritten by the client's upload capability
    after server verification finishes but before promotion copy executes, the conditioned
    copy fails, no payment evidence or audit/outbox events are persisted, no idempotency
    completion occurs, and no corrupted final object is stored.

    Then verifies that normal un-tampered finalization succeeds with matching SHA-256.
    """
    env = await _create_env(business_session, name="Storage TOCTOU Race")
    app = _app_using_session(business_session)

    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test"
    ) as client:
        payment = await _create_payment(client, env, method="YAPE", amount="50.00")
        payment_id = payment["id"]

        headers = {
            "X-Business-Id": str(env.business.id),
            "X-Development-User-Id": str(env.user.id),
        }

        # 1. Upload staging bytes A
        bytes_a = TINY_PNG_BYTES
        sha256_a = TINY_PNG_SHA256
        size_a = TINY_PNG_SIZE

        intent_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": size_a,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert intent_res.status_code == 201
        intent_data = intent_res.json()
        staging_key = intent_data["storage_key"]
        upload_url = intent_data["upload_url"]
        upload_fields = intent_data["upload_fields"]

        # Client uploads bytes A to staging
        post_a_res = await _upload_to_storage(
            upload_url, upload_fields, bytes_a, mime_type="image/png"
        )
        assert post_a_res.status_code in (200, 204)

        # 2, 3, 4. Coordinate race: hook promote_staging_object to pause execution
        # server reads/verifies/hash A -> pause just BEFORE copy
        verified_event = asyncio.Event()
        resume_copy_event = asyncio.Event()

        real_promote = S3CompatibleStorageAdapter.promote_staging_object

        async def hooked_promote(
            self: S3CompatibleStorageAdapter,
            *,
            staging_key: str,
            final_key: str,
            source_etag: str | None = None,
        ) -> None:
            # Signal that verification and hashing of A completed and server reached copy phase
            verified_event.set()
            # Pause server execution right before executing conditional copy
            await resume_copy_event.wait()
            return await real_promote(
                self, staging_key=staging_key, final_key=final_key, source_etag=source_etag
            )

        monkeypatch.setattr(S3CompatibleStorageAdapter, "promote_staging_object", hooked_promote)

        finalize_headers = {
            **headers,
            "Idempotency-Key": f"finalize-race-{uuid4().hex}",
        }
        finalize_payload = {
            "storage_key": staging_key,
            "sha256": sha256_a,
            "mime_type": "image/png",
            "size_bytes": size_a,
            "evidence_type": "PAYMENT_RECEIPT",
            "capture_source": "CAMERA",
            "captured_at": "2026-09-09T20:00:00Z",
        }

        # 2. Finalize begins concurrently
        finalize_task = asyncio.create_task(
            client.post(
                f"/api/v1/payments/{payment_id}/evidence",
                json=finalize_payload,
                headers=finalize_headers,
            )
        )

        # 3. Wait until server has read/verified/hashed bytes A and paused before copy
        await verified_event.wait()

        # 5. Overwrite staging using the client's upload capability with bytes B
        bytes_b = b"COMPLETELY_DIFFERENT_TAMPERED_BYTES_B"
        post_b_res = await _upload_to_storage(
            upload_url, upload_fields, bytes_b, mime_type="image/png"
        )
        assert post_b_res.status_code in (200, 204)

        # 6. Release copy execution
        resume_copy_event.set()

        # 7. Conditional copy must fail
        finalize_res = await finalize_task
        assert finalize_res.status_code == 422
        problem = finalize_res.json()
        assert problem["application_code"] == "evidence_verification_failed"

        # 8. Finalize does NOT persist Evidence
        pe_count = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == env.business.id,
                PaymentEvidenceRecord.payment_id == UUID(payment_id),
            )
        )
        assert pe_count == 0

        # 9. No Audit
        audit_count = await business_session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == env.business.id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_UPLOADED",
            )
        )
        assert audit_count == 0

        # 10. No Outbox
        outbox_count = await business_session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.business_id == env.business.id,
                OutboxEventRecord.event_type == "evidence.uploaded",
            )
        )
        assert outbox_count == 0

        # 11. No successful idempotency completion
        completed_idemp = await business_session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == env.business.id,
                IdempotencyKeyRecord.key == finalize_headers["Idempotency-Key"],
                IdempotencyKeyRecord.completed_at.is_not(None),
            )
        )
        assert completed_idemp == 0

        # 12. No final object considered valid with SHA of A
        settings = Settings(environment=Environment.TEST)
        s3_client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint_url,
            region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        final_storage_key = staging_key.replace("/staging/", "/evidence/")
        try:
            s3_client.head_object(Bucket=settings.s3_bucket, Key=final_storage_key)
            get_final = s3_client.get_object(Bucket=settings.s3_bucket, Key=final_storage_key)
            final_sha = hashlib.sha256(get_final["Body"].read()).hexdigest()
            assert final_sha != sha256_a
        except ClientError as e:
            assert e.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound")

        # Staging object remains intact holding bytes B for clean retry or subsequent flow
        staging_head = s3_client.head_object(Bucket=settings.s3_bucket, Key=staging_key)
        assert staging_head["ContentLength"] == len(bytes_b)

        # -------------------------------------------------------------
        # Normal case: sin overwrite -> verify -> conditioned copy -> 201 -> SHA matches
        # -------------------------------------------------------------
        monkeypatch.undo()

        # Request a new upload intent for valid bytes
        normal_intent_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence/upload-intent",
            json={
                "mime_type": "image/png",
                "size_bytes": size_a,
                "capture_source": "CAMERA",
            },
            headers=headers,
        )
        assert normal_intent_res.status_code == 201
        normal_intent = normal_intent_res.json()
        normal_staging_key = normal_intent["storage_key"]
        normal_upload_url = normal_intent["upload_url"]
        normal_upload_fields = normal_intent["upload_fields"]

        # Upload bytes A without any overwrite
        normal_upload_res = await _upload_to_storage(
            normal_upload_url, normal_upload_fields, bytes_a, mime_type="image/png"
        )
        assert normal_upload_res.status_code in (200, 204)

        # Finalize without overwrite -> conditioned copy succeeds -> 201
        normal_finalize_headers = {
            **headers,
            "Idempotency-Key": f"finalize-normal-{uuid4().hex}",
        }
        normal_finalize_res = await client.post(
            f"/api/v1/payments/{payment_id}/evidence",
            json={
                "storage_key": normal_staging_key,
                "sha256": sha256_a,
                "mime_type": "image/png",
                "size_bytes": size_a,
                "evidence_type": "PAYMENT_RECEIPT",
                "capture_source": "CAMERA",
                "captured_at": "2026-09-09T20:00:00Z",
            },
            headers=normal_finalize_headers,
        )
        assert normal_finalize_res.status_code == 201
        evidence = normal_finalize_res.json()
        assert evidence["status"] == "UPLOADED"
        assert evidence["sha256"] == sha256_a

        normal_final_key = evidence["storage_key"]
        assert normal_final_key == normal_staging_key.replace("/staging/", "/evidence/")

        # Verify stored bytes in MinIO match SHA-256 in DB
        normal_get = s3_client.get_object(Bucket=settings.s3_bucket, Key=normal_final_key)
        final_bytes = normal_get["Body"].read()
        assert hashlib.sha256(final_bytes).hexdigest() == sha256_a
        assert evidence["sha256"] == hashlib.sha256(final_bytes).hexdigest()

        # Database has exactly 1 PaymentEvidence for this payment
        final_pe_count = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == env.business.id,
                PaymentEvidenceRecord.payment_id == UUID(payment_id),
            )
        )
        assert final_pe_count == 1
