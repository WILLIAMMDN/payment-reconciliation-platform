"""Real VS02 evidence pipeline across API, MinIO, PostgreSQL, Redis, and Tesseract."""

import asyncio
import hashlib
import json
import os
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import cast
from uuid import UUID, uuid4

import boto3
import httpx
import pytest
from alembic import command
from alembic.config import Config as AlembicConfig
from botocore.client import Config
from httpx import ASGITransport, AsyncClient
from pydantic import PostgresDsn
from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.extraction.application.processor import (
    EvidenceExtractionProcessor,
    EvidenceUploadedJob,
)
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)
from recon_api.modules.payments.infrastructure.storage import S3CompatibleStorageAdapter
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord
from redis.typing import EncodableT
from sqlalchemy import delete, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from recon_worker.config import WorkerSettings
from recon_worker.database import WorkerDatabase
from recon_worker.ocr.consumer import EvidenceStreamConsumer
from recon_worker.ocr.tesseract import TesseractOcrEngine
from recon_worker.outbox.dispatcher import OutboxDispatcher
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import RedisStreamPublisher

from .support import redis_client
from .support import settings as worker_settings

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("RUN_WORKER_INTEGRATION_TESTS") != "1",
        reason="requires PostgreSQL, Redis, MinIO, and real Tesseract spa+eng",
    ),
]

_FIXTURE = Path(__file__).parents[1] / "fixtures" / "synthetic_yape_receipt.png"
_UNREADABLE_FIXTURE = Path(__file__).parents[1] / "fixtures" / "synthetic_unreadable_receipt.png"
_REPOSITORY_ROOT = Path(__file__).parents[4]
_TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02"
    b"\xfe\xdc\xccY\xe7\x00\x00\x00\x00IEND\xaeB`\x82"
)


@dataclass(frozen=True, slots=True)
class PipelineEnvironment:
    user_id: UUID
    business_id: UUID
    branch_id: UUID
    register_id: UUID
    shift_id: UUID


async def _seed_environment(database: WorkerDatabase) -> PipelineEnvironment:
    async with database.session_factory.begin() as session:
        user = UserRecord()
        business = BusinessRecord(name=f"OCR E2E {uuid4()}", currency="PEN")
        session.add_all([user, business])
        await session.flush()
        session.add(
            MembershipRecord(
                business_id=business.id,
                user_id=user.id,
                role=BusinessRole.OWNER,
            )
        )
        branch = BranchRecord(business_id=business.id, name="Synthetic Branch")
        session.add(branch)
        await session.flush()
        register = RegisterRecord(
            business_id=business.id,
            branch_id=branch.id,
            name="Synthetic Register",
            code=f"OCR-{business.id.hex[:12]}",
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
        return PipelineEnvironment(user.id, business.id, branch.id, register.id, shift.id)


async def _create_isolated_database(
    base_settings: WorkerSettings,
) -> tuple[WorkerSettings, str]:
    database_name = f"recon_ocr_e2e_{uuid4().hex}"
    base_url = make_url(str(base_settings.database_url))
    admin_url = base_url.set(database="postgres")
    engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            await connection.execute(text(f'CREATE DATABASE "{database_name}"'))
    finally:
        await engine.dispose()
    isolated_url = base_url.set(database=database_name).render_as_string(hide_password=False)
    alembic = AlembicConfig(str(_REPOSITORY_ROOT / "apps" / "api" / "alembic.ini"))
    alembic.set_main_option("sqlalchemy.url", isolated_url.replace("%", "%%"))
    await asyncio.to_thread(command.upgrade, alembic, "head")
    return (
        WorkerSettings(
            database_url=PostgresDsn(isolated_url),
            redis_url=base_settings.redis_url,
            redis_stream_name=base_settings.redis_stream_name,
            s3_endpoint_url=base_settings.s3_endpoint_url,
            s3_region=base_settings.s3_region,
            s3_bucket=base_settings.s3_bucket,
            s3_access_key=base_settings.s3_access_key,
            s3_secret_key=base_settings.s3_secret_key,
        ),
        database_name,
    )


async def _drop_isolated_database(base_settings: WorkerSettings, database_name: str) -> None:
    admin_url = make_url(str(base_settings.database_url)).set(database="postgres")
    engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            await connection.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :database_name AND pid <> pg_backend_pid()"
                ),
                {"database_name": database_name},
            )
            await connection.execute(text(f'DROP DATABASE IF EXISTS "{database_name}"'))
    finally:
        await engine.dispose()


async def _create_uploaded_evidence(
    client: AsyncClient,
    environment: PipelineEnvironment,
    payload: bytes,
    *,
    sale_suffix: str,
) -> tuple[dict[str, object], str]:
    identity_headers = {
        "X-Business-Id": str(environment.business_id),
        "X-Development-User-Id": str(environment.user_id),
    }
    sale_response = await client.post(
        "/api/v1/sales",
        headers={**identity_headers, "Idempotency-Key": f"sale-{sale_suffix}"},
        json={
            "branch_id": str(environment.branch_id),
            "register_id": str(environment.register_id),
            "shift_id": str(environment.shift_id),
            "sale_number": f"OCR-{sale_suffix}",
            "total_amount": "50.00",
            "currency": "PEN",
        },
    )
    assert sale_response.status_code == 201, sale_response.text
    payment_response = await client.post(
        "/api/v1/payments",
        headers={**identity_headers, "Idempotency-Key": f"payment-{sale_suffix}"},
        json={
            "sale_id": sale_response.json()["id"],
            "method": "YAPE",
            "amount": "50.00",
            "currency": "PEN",
        },
    )
    assert payment_response.status_code == 201, payment_response.text
    payment_id = payment_response.json()["id"]

    intent_response = await client.post(
        f"/api/v1/payments/{payment_id}/evidence/upload-intent",
        headers=identity_headers,
        json={
            "mime_type": "image/png",
            "size_bytes": len(payload),
            "capture_source": "FILE",
        },
    )
    assert intent_response.status_code == 201, intent_response.text
    intent = intent_response.json()
    async with httpx.AsyncClient() as storage_client:
        upload_response = await storage_client.post(
            intent["upload_url"],
            data=intent["upload_fields"],
            files={"file": ("synthetic-receipt.png", payload, "image/png")},
        )
    assert upload_response.status_code in (200, 204), upload_response.text

    finalize_response = await client.post(
        f"/api/v1/payments/{payment_id}/evidence",
        headers={**identity_headers, "Idempotency-Key": f"evidence-{sale_suffix}"},
        json={
            "storage_key": intent["storage_key"],
            "sha256": hashlib.sha256(payload).hexdigest(),
            "mime_type": "image/png",
            "size_bytes": len(payload),
            "evidence_type": "PAYMENT_RECEIPT",
            "capture_source": "FILE",
            "captured_at": "2026-09-09T20:10:00Z",
        },
    )
    assert finalize_response.status_code == 201, finalize_response.text
    return finalize_response.json(), intent["storage_key"]


def _event_fields(evidence: dict[str, object], *, event_id: UUID | None = None) -> dict[str, str]:
    payload = {
        "business_id": evidence["business_id"],
        "payment_id": evidence["payment_id"],
        "evidence_id": evidence["id"],
        "storage_key": evidence["storage_key"],
    }
    return {
        "event_id": str(event_id or uuid4()),
        "business_id": str(evidence["business_id"]),
        "event_type": "evidence.uploaded",
        "aggregate_type": "PaymentEvidence",
        "aggregate_id": str(evidence["id"]),
        "occurred_at": "2026-09-09T20:10:00+00:00",
        "payload_json": json.dumps(payload, separators=(",", ":"), sort_keys=True),
    }


def _encodable(fields: dict[str, str]) -> dict[EncodableT, EncodableT]:
    return cast(dict[EncodableT, EncodableT], fields)


def _consumer(
    redis: object,
    processor: EvidenceExtractionProcessor,
    *,
    stream: str,
    group: str,
    name: str,
    batch_size: int = 100,
) -> EvidenceStreamConsumer:
    return EvidenceStreamConsumer(
        redis,  # type: ignore[arg-type]
        processor,
        stream_name=stream,
        group_name=group,
        consumer_name=name,
        batch_size=batch_size,
        reclaim_idle_ms=1,
    )


async def _cleanup(
    database: WorkerDatabase,
    environment: PipelineEnvironment,
    storage_client: object,
    storage_keys: list[str],
) -> None:
    for key in storage_keys:
        storage_client.delete_object(Bucket="payment-evidence", Key=key)  # type: ignore[attr-defined]
    async with database.session_factory.begin() as session:
        business_id = environment.business_id
        await session.execute(
            delete(PaymentDuplicateCandidateRecord).where(
                PaymentDuplicateCandidateRecord.business_id == business_id
            )
        )
        await session.execute(
            delete(PaymentEvidenceExtractionRecord).where(
                PaymentEvidenceExtractionRecord.business_id == business_id
            )
        )
        await session.execute(
            delete(PaymentEvidenceRecord).where(PaymentEvidenceRecord.business_id == business_id)
        )
        await session.execute(
            delete(PaymentAllocationRecord).where(
                PaymentAllocationRecord.business_id == business_id
            )
        )
        await session.execute(delete(PaymentRecord).where(PaymentRecord.business_id == business_id))
        await session.execute(delete(SaleRecord).where(SaleRecord.business_id == business_id))
        await session.execute(
            delete(AuditEventRecord).where(AuditEventRecord.business_id == business_id)
        )
        await session.execute(
            delete(OutboxEventRecord).where(OutboxEventRecord.business_id == business_id)
        )
        await session.execute(
            delete(IdempotencyKeyRecord).where(IdempotencyKeyRecord.business_id == business_id)
        )
        await session.execute(delete(ShiftRecord).where(ShiftRecord.business_id == business_id))
        await session.execute(
            delete(RegisterRecord).where(RegisterRecord.business_id == business_id)
        )
        await session.execute(delete(BranchRecord).where(BranchRecord.business_id == business_id))
        await session.execute(
            delete(MembershipRecord).where(MembershipRecord.business_id == business_id)
        )
        await session.execute(delete(BusinessRecord).where(BusinessRecord.id == business_id))
        await session.execute(delete(UserRecord).where(UserRecord.id == environment.user_id))


def test_real_pipeline_concurrency_redelivery_and_failures() -> None:
    async def scenario() -> None:
        base_worker_settings = worker_settings()
        resolved_worker_settings, database_name = await _create_isolated_database(
            base_worker_settings
        )
        database = WorkerDatabase.from_settings(resolved_worker_settings)
        redis = redis_client(resolved_worker_settings)
        environment = await _seed_environment(database)
        other_environment = await _seed_environment(database)
        storage_keys: list[str] = []
        streams: list[str] = []
        storage_adapter = S3CompatibleStorageAdapter(
            endpoint_url=resolved_worker_settings.s3_endpoint_url,
            region=resolved_worker_settings.s3_region,
            bucket=resolved_worker_settings.s3_bucket,
            access_key=resolved_worker_settings.s3_access_key,
            secret_key=resolved_worker_settings.s3_secret_key,
        )
        storage_adapter.provision_storage()
        direct_storage = boto3.client(
            "s3",
            endpoint_url=resolved_worker_settings.s3_endpoint_url,
            region_name=resolved_worker_settings.s3_region,
            aws_access_key_id=resolved_worker_settings.s3_access_key,
            aws_secret_access_key=resolved_worker_settings.s3_secret_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        )
        api_settings = Settings(
            environment=Environment.TEST,
            database_url=PostgresDsn(str(resolved_worker_settings.database_url)),
            s3_endpoint_url=resolved_worker_settings.s3_endpoint_url,
            s3_region=resolved_worker_settings.s3_region,
            s3_bucket=resolved_worker_settings.s3_bucket,
            s3_access_key=resolved_worker_settings.s3_access_key,
            s3_secret_key=resolved_worker_settings.s3_secret_key,
        )
        app = create_app(api_settings)
        fixture_payload = _FIXTURE.read_bytes()
        identity_headers = {
            "X-Business-Id": str(environment.business_id),
            "X-Development-User-Id": str(environment.user_id),
        }
        try:
            async with AsyncClient(
                transport=ASGITransport(app=app), base_url="http://test"
            ) as client:
                # Complete real path: API upload/finalize -> outbox dispatcher -> Redis
                # consumer -> MinIO SHA -> Tesseract -> normalization -> read API.
                evidence, staging_key = await _create_uploaded_evidence(
                    client, environment, fixture_payload, sale_suffix=uuid4().hex
                )
                storage_keys.extend([staging_key, str(evidence["storage_key"])])
                stream = f"test:ocr:e2e:{uuid4()}"
                streams.append(stream)
                dispatcher = OutboxDispatcher(
                    database.session_factory,
                    OutboxRepository(),
                    RedisStreamPublisher(redis, stream),
                    batch_size=1_000,
                )
                await dispatcher.dispatch_once()
                processor = EvidenceExtractionProcessor(
                    database.session_factory,
                    storage_adapter,
                    TesseractOcrEngine(),
                )
                consumer = _consumer(
                    redis,
                    processor,
                    stream=stream,
                    group=f"test:ocr:group:{uuid4()}",
                    name="e2e-consumer",
                )
                await consumer.consume_once(block_ms=100)

                evidence_list = await client.get(
                    f"/api/v1/payments/{evidence['payment_id']}/evidence",
                    headers=identity_headers,
                )
                assert evidence_list.status_code == 200
                listed = next(item for item in evidence_list.json() if item["id"] == evidence["id"])
                assert listed["status"] == "EXTRACTED"
                extraction_response = await client.get(
                    f"/api/v1/payments/{evidence['payment_id']}/evidence/"
                    f"{evidence['id']}/extraction",
                    headers=identity_headers,
                )
                assert extraction_response.status_code == 200
                extraction = extraction_response.json()
                assert extraction["status"] == "EXTRACTED"
                assert extraction["engine"] == "tesseract"
                assert extraction["engine_version"]
                assert extraction["fields"]["payment_method"]["value"] == "YAPE"
                assert extraction["fields"]["amount"]["value"] == "50.00"
                assert extraction["fields"]["currency"]["value"] == "PEN"
                assert extraction["fields"]["operation_code"]["value"] == "123456789"
                assert extraction["fields"]["occurred_at"]["value"] == "2026-09-09T20:10:00"
                assert 0 < extraction["overall_confidence"] <= 100

                other_headers = {
                    "X-Business-Id": str(other_environment.business_id),
                    "X-Development-User-Id": str(other_environment.user_id),
                }
                cross_business_list = await client.get(
                    f"/api/v1/payments/{evidence['payment_id']}/evidence",
                    headers=other_headers,
                )
                cross_business_extraction = await client.get(
                    f"/api/v1/payments/{evidence['payment_id']}/evidence/"
                    f"{evidence['id']}/extraction",
                    headers=other_headers,
                )
                assert cross_business_list.status_code == 404
                assert cross_business_extraction.status_code == 404

                await dispatcher.dispatch_once()
                completed_messages = [
                    fields
                    for _, fields in await redis.xrange(stream)
                    if fields["event_type"] == "extraction.completed"
                    and json.loads(fields["payload_json"])["evidence_id"] == evidence["id"]
                ]
                assert len(completed_messages) == 1
                completed_payload = json.loads(completed_messages[0]["payload_json"])
                assert set(completed_payload) == {
                    "business_id",
                    "payment_id",
                    "evidence_id",
                    "extraction_id",
                    "status",
                }

                # Two consumers receive duplicate transport entries for one fresh
                # evidence. A harmless trailing byte gives it a different SHA while
                # preserving the same OCR fields, so this also exercises field-based
                # duplicate detection from extraction.completed.
                concurrent_evidence, concurrent_staging = await _create_uploaded_evidence(
                    client, environment, fixture_payload + b"\n", sale_suffix=uuid4().hex
                )
                storage_keys.extend([concurrent_staging, str(concurrent_evidence["storage_key"])])
                concurrent_stream = f"test:ocr:concurrent:{uuid4()}"
                concurrent_group = f"test:ocr:group:{uuid4()}"
                streams.append(concurrent_stream)
                duplicate_fields = _event_fields(concurrent_evidence)
                await redis.xadd(concurrent_stream, _encodable(duplicate_fields))
                await redis.xadd(concurrent_stream, _encodable(duplicate_fields))
                first = _consumer(
                    redis,
                    EvidenceExtractionProcessor(
                        database.session_factory, storage_adapter, TesseractOcrEngine()
                    ),
                    stream=concurrent_stream,
                    group=concurrent_group,
                    name="consumer-a",
                    batch_size=1,
                )
                second = _consumer(
                    redis,
                    EvidenceExtractionProcessor(
                        database.session_factory, storage_adapter, TesseractOcrEngine()
                    ),
                    stream=concurrent_stream,
                    group=concurrent_group,
                    name="consumer-b",
                    batch_size=1,
                )
                await first.ensure_group()
                await asyncio.wait_for(
                    asyncio.gather(
                        first.consume_once(block_ms=500),
                        second.consume_once(block_ms=500),
                    ),
                    timeout=30,
                )
                async with database.session_factory() as session:
                    concurrent_count = await session.scalar(
                        select(func.count())
                        .select_from(PaymentEvidenceExtractionRecord)
                        .where(
                            PaymentEvidenceExtractionRecord.evidence_id
                            == UUID(str(concurrent_evidence["id"]))
                        )
                    )
                    candidates = list(
                        await session.scalars(
                            select(PaymentDuplicateCandidateRecord).where(
                                PaymentDuplicateCandidateRecord.business_id
                                == environment.business_id
                            )
                        )
                    )
                assert concurrent_count == 1
                field_candidate = next(
                    candidate
                    for candidate in candidates
                    if {
                        candidate.payment_a_id,
                        candidate.payment_b_id,
                    }
                    == {
                        UUID(str(evidence["payment_id"])),
                        UUID(str(concurrent_evidence["payment_id"])),
                    }
                )
                assert "SAME_OPERATION_CODE" in field_candidate.signals_json
                assert "IDENTICAL_EVIDENCE_SHA" not in field_candidate.signals_json

                # Commit without XACK, then reclaim the pending message and ACK the
                # idempotent terminal observation from another consumer.
                recovery_evidence, recovery_staging = await _create_uploaded_evidence(
                    client, environment, fixture_payload, sale_suffix=uuid4().hex
                )
                storage_keys.extend([recovery_staging, str(recovery_evidence["storage_key"])])
                recovery_stream = f"test:ocr:recovery:{uuid4()}"
                recovery_group = f"test:ocr:group:{uuid4()}"
                streams.append(recovery_stream)
                recovery_fields = _event_fields(recovery_evidence)
                await redis.xadd(recovery_stream, _encodable(recovery_fields))
                await redis.xgroup_create(recovery_stream, recovery_group, id="0-0")
                claimed = await redis.xreadgroup(
                    recovery_group,
                    "crashed-consumer",
                    {recovery_stream: ">"},
                    count=1,
                )
                assert claimed
                recovery_job = EvidenceUploadedJob(
                    event_id=UUID(recovery_fields["event_id"]),
                    business_id=UUID(str(recovery_evidence["business_id"])),
                    payment_id=UUID(str(recovery_evidence["payment_id"])),
                    evidence_id=UUID(str(recovery_evidence["id"])),
                )
                await processor.process(recovery_job)
                await asyncio.sleep(0.01)
                recovery_consumer = _consumer(
                    redis,
                    processor,
                    stream=recovery_stream,
                    group=recovery_group,
                    name="recovery-consumer",
                    batch_size=1,
                )
                assert await recovery_consumer.consume_once(block_ms=100) == 1
                pending = await redis.xpending(recovery_stream, recovery_group)
                assert pending["pending"] == 0
                async with database.session_factory() as session:
                    recovery_count = await session.scalar(
                        select(func.count())
                        .select_from(PaymentEvidenceExtractionRecord)
                        .where(
                            PaymentEvidenceExtractionRecord.evidence_id
                            == UUID(str(recovery_evidence["id"]))
                        )
                    )
                assert recovery_count == 1

                # A real image with no readable text fails without invented fields.
                unreadable, unreadable_staging = await _create_uploaded_evidence(
                    client,
                    environment,
                    _UNREADABLE_FIXTURE.read_bytes(),
                    sale_suffix=uuid4().hex,
                )
                storage_keys.extend([unreadable_staging, str(unreadable["storage_key"])])
                unreadable_stream = f"test:ocr:unreadable:{uuid4()}"
                streams.append(unreadable_stream)
                await redis.xadd(unreadable_stream, _encodable(_event_fields(unreadable)))
                unreadable_consumer = _consumer(
                    redis,
                    processor,
                    stream=unreadable_stream,
                    group=f"test:ocr:group:{uuid4()}",
                    name="unreadable-consumer",
                )
                await unreadable_consumer.consume_once(block_ms=100)
                unreadable_response = await client.get(
                    f"/api/v1/payments/{unreadable['payment_id']}/evidence/"
                    f"{unreadable['id']}/extraction",
                    headers=identity_headers,
                )
                assert unreadable_response.status_code == 200
                unreadable_result = unreadable_response.json()
                assert unreadable_result["status"] == "FAILED"
                assert unreadable_result["error_code"] == "OCR_NO_TEXT"
                assert all(value is None for value in unreadable_result["fields"].values())

                # Corrupting the final object is rejected by the worker's second SHA check.
                corrupt, corrupt_staging = await _create_uploaded_evidence(
                    client, environment, fixture_payload, sale_suffix=uuid4().hex
                )
                storage_keys.extend([corrupt_staging, str(corrupt["storage_key"])])
                direct_storage.put_object(
                    Bucket=resolved_worker_settings.s3_bucket,
                    Key=str(corrupt["storage_key"]),
                    Body=_TINY_PNG,
                    ContentType="image/png",
                )
                corrupt_stream = f"test:ocr:corrupt:{uuid4()}"
                streams.append(corrupt_stream)
                await redis.xadd(corrupt_stream, _encodable(_event_fields(corrupt)))
                corrupt_consumer = _consumer(
                    redis,
                    processor,
                    stream=corrupt_stream,
                    group=f"test:ocr:group:{uuid4()}",
                    name="corrupt-consumer",
                )
                await corrupt_consumer.consume_once(block_ms=100)
                corrupt_response = await client.get(
                    f"/api/v1/payments/{corrupt['payment_id']}/evidence/{corrupt['id']}/extraction",
                    headers=identity_headers,
                )
                assert corrupt_response.status_code == 200
                corrupt_result = corrupt_response.json()
                assert corrupt_result["status"] == "FAILED"
                assert corrupt_result["error_code"] == "STORAGE_HASH_MISMATCH"
                assert all(value is None for value in corrupt_result["fields"].values())

                async with database.session_factory() as session:
                    payment_statuses = list(
                        (
                            await session.scalars(
                                select(PaymentRecord.verification_status).where(
                                    PaymentRecord.business_id == environment.business_id
                                )
                            )
                        ).all()
                    )
                    duplicate_statuses = list(
                        (
                            await session.scalars(
                                select(PaymentRecord.duplicate_status).where(
                                    PaymentRecord.business_id == environment.business_id
                                )
                            )
                        ).all()
                    )
                    candidate_count = await session.scalar(
                        select(func.count())
                        .select_from(PaymentDuplicateCandidateRecord)
                        .where(
                            PaymentDuplicateCandidateRecord.business_id == environment.business_id
                        )
                    )
                    audit_actions = set(
                        (
                            await session.scalars(
                                select(AuditEventRecord.action).where(
                                    AuditEventRecord.business_id == environment.business_id
                                )
                            )
                        ).all()
                    )
                assert payment_statuses and set(payment_statuses) == {"RECORDED"}
                assert candidate_count is not None and candidate_count > 0
                assert set(duplicate_statuses) <= {"NONE", "POSSIBLE_DUPLICATE"}
                assert "PAYMENT_EVIDENCE_EXTRACTED" in audit_actions
                assert "PAYMENT_EVIDENCE_EXTRACTION_FAILED" in audit_actions
        finally:
            for stream in streams:
                await redis.delete(stream)
            await _cleanup(database, environment, direct_storage, storage_keys)
            await _cleanup(database, other_environment, direct_storage, [])
            await app.state.database.dispose()
            await redis.aclose()
            await database.dispose()
            await _drop_isolated_database(base_worker_settings, database_name)

    asyncio.run(scenario())
