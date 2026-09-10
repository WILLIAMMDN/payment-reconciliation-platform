"""PostgreSQL integration tests for auditable human evidence review."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, cast
from uuid import UUID, uuid4

import boto3
import httpx
import pytest
from botocore.client import Config
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings, get_settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.application import reviews as review_application
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord, PaymentRecord
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.payments.infrastructure.storage import (
    S3CompatibleStorageAdapter,
    generate_evidence_storage_key,
    generate_staging_storage_key,
)
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02"
    b"\xfe\xdc\xccY\xe7\x00\x00\x00\x00IEND\xaeB`\x82"
)


@dataclass(frozen=True, slots=True)
class ReviewEnvironment:
    business_id: UUID
    user_id: UUID
    payment_id: UUID
    evidence_id: UUID
    extraction_id: UUID
    storage_key: str


async def _seed_review_environment(
    session: AsyncSession,
    *,
    status: str = "EXTRACTED",
    extraction_status: str = "EXTRACTED",
    error_code: str | None = None,
    storage_key: str | None = None,
    role: BusinessRole = BusinessRole.OWNER,
) -> ReviewEnvironment:
    now = datetime.now(UTC)
    user = UserRecord()
    business = BusinessRecord(name=f"Review {uuid4().hex[:8]}", currency="PEN")
    session.add_all([user, business])
    await session.flush()
    session.add(MembershipRecord(business_id=business.id, user_id=user.id, role=role))
    branch = BranchRecord(business_id=business.id, name="Review branch")
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Review register",
        code=f"REV-{uuid4().hex[:8]}",
    )
    session.add(register)
    await session.flush()
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("0.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    payment = PaymentRecord(
        business_id=business.id,
        shift_id=shift.id,
        created_by_user_id=user.id,
        method="YAPE",
        amount=Decimal("50.00"),
        currency="PEN",
        verification_status="RECORDED",
        duplicate_status="NONE",
        occurred_at=now,
        created_at=now,
    )
    session.add(payment)
    await session.flush()
    evidence = PaymentEvidenceRecord(
        business_id=business.id,
        payment_id=payment.id,
        storage_key=storage_key or generate_evidence_storage_key(business.id, payment.id),
        sha256="0" * 64,
        mime_type="image/png",
        size_bytes=len(_PNG),
        evidence_type="PAYMENT_RECEIPT",
        capture_source="FILE",
        status=status,
        captured_at=now,
        created_at=now,
    )
    session.add(evidence)
    await session.flush()
    extraction = PaymentEvidenceExtractionRecord(
        business_id=business.id,
        evidence_id=evidence.id,
        engine="tesseract",
        engine_version="5.5.0",
        status=extraction_status,
        attempts=1,
        raw_text="Yape S/ 49.00 para Tienda OP-123",
        fields_json={
            "payment_method": {"value": "YAPE", "confidence": 94},
            "amount": {"value": "49.00", "confidence": 71},
            "currency": {"value": "PEN", "confidence": 88},
            "operation_code": {"value": "OP-123", "confidence": 62},
            "recipient": {"value": "Tienda", "confidence": 81},
            "occurred_at": None,
        },
        overall_confidence=79 if extraction_status == "EXTRACTED" else 0,
        error_code=error_code,
        started_at=now,
        completed_at=now,
        created_at=now,
    )
    session.add(extraction)
    await session.flush()
    return ReviewEnvironment(
        business_id=business.id,
        user_id=user.id,
        payment_id=payment.id,
        evidence_id=evidence.id,
        extraction_id=extraction.id,
        storage_key=evidence.storage_key,
    )


def _headers(environment: ReviewEnvironment, *, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(environment.business_id),
        "X-Development-User-Id": str(environment.user_id),
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


async def test_review_history_preserves_ocr_and_records_atomic_events(
    business_session: AsyncSession,
) -> None:
    environment = await _seed_review_environment(business_session)
    app = _app_using_session(business_session)
    path = f"/api/v1/payments/{environment.payment_id}/evidence/{environment.evidence_id}/reviews"
    first_key = f"review-{uuid4().hex}"
    first_payload = {
        "corrections": {"amount": "50.00", "recipient": None},
        "reason": "Amount checked against the receipt",
    }

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first = await client.post(
            path, json=first_payload, headers=_headers(environment, key=first_key)
        )
        assert first.status_code == 201
        first_body = first.json()
        assert first_body["revision"] == 1
        assert first_body["corrections"] == {"amount": "50.00", "recipient": None}
        assert first_body["effective_fields"]["amount"] == {
            "value": "50.00",
            "source": "HUMAN_REVIEW",
            "ocr_confidence": 71,
        }
        assert first_body["effective_fields"]["payment_method"]["source"] == "OCR"
        assert first_body["effective_fields"]["recipient"]["value"] is None

        second = await client.post(
            path,
            json={
                "corrections": {"operation_code": "OP-999"},
                "reason": "Operation code rechecked",
            },
            headers=_headers(environment, key=f"review-{uuid4().hex}"),
        )
        assert second.status_code == 201
        second_body = second.json()
        assert second_body["revision"] == 2
        assert second_body["effective_fields"]["amount"] == first_body["effective_fields"]["amount"]
        assert second_body["effective_fields"]["operation_code"]["value"] == "OP-999"

        replay = await client.post(
            path, json=first_payload, headers=_headers(environment, key=first_key)
        )
        assert replay.status_code == 201
        assert replay.json() == first_body

        conflict = await client.post(
            path,
            json={"corrections": {"amount": "51.00"}, "reason": first_payload["reason"]},
            headers=_headers(environment, key=first_key),
        )
        assert conflict.status_code == 409
        assert conflict.json()["application_code"] == "idempotency_conflict"

        history = await client.get(path, headers=_headers(environment))
        assert history.status_code == 200
        assert [review["revision"] for review in history.json()] == [1, 2]

    evidence = await business_session.get(PaymentEvidenceRecord, environment.evidence_id)
    extraction = await business_session.get(
        PaymentEvidenceExtractionRecord, environment.extraction_id
    )
    payment = await business_session.get(PaymentRecord, environment.payment_id)
    assert evidence is not None and evidence.status == "REVIEWED"
    assert payment is not None and payment.verification_status == "RECORDED"
    assert extraction is not None
    assert extraction.raw_text == "Yape S/ 49.00 para Tienda OP-123"
    assert extraction.fields_json["amount"] == {"value": "49.00", "confidence": 71}
    assert extraction.overall_confidence == 79

    reviews = (
        await business_session.scalars(
            select(PaymentEvidenceReviewRecord)
            .where(PaymentEvidenceReviewRecord.evidence_id == environment.evidence_id)
            .order_by(PaymentEvidenceReviewRecord.revision)
        )
    ).all()
    assert len(reviews) == 2
    audits = (
        await business_session.scalars(
            select(AuditEventRecord).where(
                AuditEventRecord.entity_id == environment.evidence_id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_REVIEWED",
            )
        )
    ).all()
    outbox = (
        await business_session.scalars(
            select(OutboxEventRecord).where(
                OutboxEventRecord.aggregate_id == environment.evidence_id,
                OutboxEventRecord.event_type == "evidence.reviewed",
            )
        )
    ).all()
    assert len(audits) == len(outbox) == 2
    assert audits[0].before_json is not None
    before_fields = cast(dict[str, Any], audits[0].before_json["effective_fields"])
    after_fields = cast(dict[str, Any], audits[0].after_json["effective_fields"])
    assert before_fields["amount"]["value"] == "49.00"
    assert after_fields["amount"]["value"] == "50.00"
    assert set(outbox[0].payload) == {
        "business_id",
        "payment_id",
        "evidence_id",
        "extraction_id",
        "review_id",
        "revision",
    }
    assert "raw_text" not in str(audits[0].after_json)
    assert "raw_text" not in str(outbox[0].payload)
    with pytest.raises(DBAPIError, match="append-only"):
        async with business_session.begin_nested():
            await business_session.execute(
                update(PaymentEvidenceReviewRecord)
                .where(PaymentEvidenceReviewRecord.id == reviews[0].id)
                .values(reason="silent overwrite")
            )


@pytest.mark.parametrize(
    ("error_code", "expected_status"),
    [("OCR_NO_TEXT", 201), ("STORAGE_HASH_MISMATCH", 409)],
)
async def test_failed_evidence_review_eligibility(
    business_session: AsyncSession,
    error_code: str,
    expected_status: int,
) -> None:
    environment = await _seed_review_environment(
        business_session,
        status="FAILED",
        extraction_status="FAILED",
        error_code=error_code,
    )
    app = _app_using_session(business_session)
    path = f"/api/v1/payments/{environment.payment_id}/evidence/{environment.evidence_id}/reviews"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            path,
            json={"corrections": {"amount": "50.00"}, "reason": "Manual reading"},
            headers=_headers(environment, key=f"review-{uuid4().hex}"),
        )
    assert response.status_code == expected_status
    if expected_status == 409:
        assert response.json()["application_code"] == "evidence_review_not_allowed"
        count = await business_session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceReviewRecord)
            .where(PaymentEvidenceReviewRecord.evidence_id == environment.evidence_id)
        )
        assert count == 0


async def test_review_endpoints_hide_cross_tenant_resources(
    business_session: AsyncSession,
) -> None:
    tenant_a = await _seed_review_environment(business_session)
    tenant_b = await _seed_review_environment(business_session)
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        foreign_payment = await client.get(
            f"/api/v1/payments/{tenant_a.payment_id}/evidence/{tenant_a.evidence_id}/reviews",
            headers=_headers(tenant_b),
        )
        foreign_evidence = await client.get(
            f"/api/v1/payments/{tenant_b.payment_id}/evidence/{tenant_a.evidence_id}/reviews",
            headers=_headers(tenant_b),
        )
    assert foreign_payment.status_code == 404
    assert foreign_payment.json()["application_code"] == "payment_not_found"
    assert foreign_evidence.status_code == 404
    assert foreign_evidence.json()["application_code"] == "evidence_not_found"


async def test_view_intent_reads_final_object_and_cannot_write(
    business_session: AsyncSession,
) -> None:
    settings = Settings(environment=Environment.TEST, s3_auto_provision=True)
    storage = S3CompatibleStorageAdapter.from_settings(settings)
    storage.provision_storage(allowed_origins=settings.cors_allowed_origins)
    direct = boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        region_name=settings.s3_region,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )
    environment = await _seed_review_environment(business_session)
    direct.put_object(
        Bucket=settings.s3_bucket,
        Key=environment.storage_key,
        Body=_PNG,
        ContentType="image/png",
    )
    app = _app_using_session(business_session)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.post(
                f"/api/v1/payments/{environment.payment_id}/evidence/"
                f"{environment.evidence_id}/view-intent",
                headers=_headers(environment),
            )
            assert response.status_code == 201
            body = response.json()
            assert "X-Amz-Signature" in body["read_url"]

        async with httpx.AsyncClient() as storage_client:
            read = await storage_client.get(body["read_url"])
            write = await storage_client.put(body["read_url"], content=b"tampered")
        assert read.status_code == 200
        assert read.content == _PNG
        assert write.status_code == 403
        assert (
            direct.get_object(Bucket=settings.s3_bucket, Key=environment.storage_key)["Body"].read()
            == _PNG
        )
    finally:
        direct.delete_object(Bucket=settings.s3_bucket, Key=environment.storage_key)


async def test_view_intent_never_exposes_staging_key(
    business_session: AsyncSession,
) -> None:
    environment = await _seed_review_environment(business_session)
    evidence = await business_session.get(PaymentEvidenceRecord, environment.evidence_id)
    assert evidence is not None
    evidence.storage_key = generate_staging_storage_key(
        environment.business_id, environment.payment_id
    )
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(
            f"/api/v1/payments/{environment.payment_id}/evidence/"
            f"{environment.evidence_id}/view-intent",
            headers=_headers(environment),
        )
    assert response.status_code == 409
    assert response.json()["application_code"] == "evidence_view_not_allowed"


async def test_concurrent_reviews_receive_sequential_revisions(database: Database) -> None:
    async with database.transaction() as session:
        environment = await _seed_review_environment(session)

    settings = Settings(environment=Environment.TEST)
    app = create_app(settings)
    app.state.database = database
    app.dependency_overrides[get_settings] = lambda: settings
    path = f"/api/v1/payments/{environment.payment_id}/evidence/{environment.evidence_id}/reviews"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first, second = await asyncio.gather(
            client.post(
                path,
                json={"corrections": {"amount": "50.00"}, "reason": "First review"},
                headers=_headers(environment, key=f"review-{uuid4().hex}"),
            ),
            client.post(
                path,
                json={"corrections": {"recipient": "Comercio"}, "reason": "Second review"},
                headers=_headers(environment, key=f"review-{uuid4().hex}"),
            ),
        )
    assert first.status_code == second.status_code == 201
    assert {first.json()["revision"], second.json()["revision"]} == {1, 2}
    async with database.transaction() as session:
        revisions = (
            await session.scalars(
                select(PaymentEvidenceReviewRecord.revision)
                .where(PaymentEvidenceReviewRecord.evidence_id == environment.evidence_id)
                .order_by(PaymentEvidenceReviewRecord.revision)
            )
        ).all()
    assert revisions == [1, 2]


async def test_command_failure_rolls_back_review_audit_outbox_and_idempotency(
    database: Database,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with database.transaction() as session:
        environment = await _seed_review_environment(session)

    async def fail_completion(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("forced completion failure")

    monkeypatch.setattr(review_application, "complete_command", fail_completion)
    key = f"review-rollback-{uuid4().hex}"
    with pytest.raises(RuntimeError, match="forced completion failure"):
        async with database.transaction() as session:
            await review_application.ReviewPaymentEvidence(session).execute(
                business_id=environment.business_id,
                actor_user_id=environment.user_id,
                payment_id=environment.payment_id,
                evidence_id=environment.evidence_id,
                corrections={"amount": "50.00"},
                reason="Rollback test",
                idempotency_key=key,
                request_id="rollback-test",
            )

    async with database.transaction() as session:
        review_count = await session.scalar(
            select(func.count())
            .select_from(PaymentEvidenceReviewRecord)
            .where(PaymentEvidenceReviewRecord.evidence_id == environment.evidence_id)
        )
        audit_count = await session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.entity_id == environment.evidence_id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_REVIEWED",
            )
        )
        outbox_count = await session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.aggregate_id == environment.evidence_id,
                OutboxEventRecord.event_type == "evidence.reviewed",
            )
        )
        idempotency_count = await session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == environment.business_id,
                IdempotencyKeyRecord.key == key,
            )
        )
        evidence_status = await session.scalar(
            select(PaymentEvidenceRecord.status).where(
                PaymentEvidenceRecord.id == environment.evidence_id
            )
        )
    assert (review_count, audit_count, outbox_count, idempotency_count) == (0, 0, 0, 0)
    assert evidence_status == "EXTRACTED"
