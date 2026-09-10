"""Crash-safe, idempotent orchestration for one evidence OCR job."""

import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from recon_api.modules.extraction.application.ports import EvidenceObjectReader, OcrEngine
from recon_api.modules.extraction.domain.models import (
    ExtractionErrorCode,
    ExtractionStatus,
    PermanentExtractionError,
)
from recon_api.modules.extraction.domain.parser import normalize_receipt
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.payments.application.duplicate_detection import BasicDuplicateDetector
from recon_api.modules.payments.domain.enums import EvidenceStatus
from recon_api.modules.payments.domain.errors import (
    EvidenceObjectNotFoundError,
    EvidenceStorageKeyInvalidError,
    EvidenceVerificationFailedError,
)
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord, PaymentRecord
from recon_api.modules.payments.infrastructure.storage import validate_storage_key


class ProcessingOutcome(StrEnum):
    """Consumer-facing outcome used only for safe acknowledgement and telemetry."""

    EXTRACTED = "EXTRACTED"
    FAILED = "FAILED"
    ALREADY_TERMINAL = "ALREADY_TERMINAL"
    EVIDENCE_NOT_FOUND = "EVIDENCE_NOT_FOUND"


@dataclass(frozen=True, slots=True)
class EvidenceUploadedJob:
    """Identifiers parsed from a generic `evidence.uploaded` envelope."""

    event_id: UUID
    business_id: UUID
    payment_id: UUID
    evidence_id: UUID


class EvidenceExtractionProcessor:
    """Persist PROCESSING, run OCR under an evidence lock, then commit one result."""

    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        object_reader: EvidenceObjectReader,
        engine: OcrEngine,
    ) -> None:
        self._session_factory = session_factory
        self._object_reader = object_reader
        self._engine = engine

    async def process(self, job: EvidenceUploadedJob) -> ProcessingOutcome:
        """Run one at-least-once job without creating a second logical extraction."""
        try:
            engine_version = await self._engine.version()
        except PermanentExtractionError as error:
            begin = await self._begin(job, engine_version="unavailable")
            if begin is not None:
                return begin
            return await self._finish_failure(job, error)

        begin = await self._begin(job, engine_version=engine_version)
        if begin is not None:
            return begin

        # The transaction deliberately holds a row lock during storage/OCR work. A
        # second delivery waits, then observes the terminal state. If this process
        # dies, PostgreSQL releases the lock while the prior PROCESSING commit remains.
        async with self._session_factory.begin() as session:
            evidence, extraction = await self._lock_processing_records(session, job)
            if evidence is None or extraction is None:
                return ProcessingOutcome.EVIDENCE_NOT_FOUND
            if evidence.status in (EvidenceStatus.EXTRACTED.value, EvidenceStatus.FAILED.value):
                return ProcessingOutcome.ALREADY_TERMINAL

            try:
                validate_storage_key(
                    evidence.storage_key,
                    expected_business_id=job.business_id,
                    expected_payment_id=job.payment_id,
                    allowed_categories=("evidence",),
                )
                payload = await self._object_reader.download_object(
                    storage_key=evidence.storage_key
                )
                if len(payload) != int(evidence.size_bytes):
                    raise PermanentExtractionError(
                        ExtractionErrorCode.STORAGE_HASH_MISMATCH,
                        "downloaded evidence size does not match the immutable record",
                    )
                downloaded_sha256 = hashlib.sha256(payload).hexdigest()
                if downloaded_sha256 != evidence.sha256:
                    raise PermanentExtractionError(
                        ExtractionErrorCode.STORAGE_HASH_MISMATCH,
                        "downloaded evidence SHA-256 does not match the immutable record",
                    )
                document = await self._engine.extract(payload, mime_type=evidence.mime_type)
                if not document.raw_text.strip() or not document.tokens:
                    raise PermanentExtractionError(
                        ExtractionErrorCode.OCR_NO_TEXT,
                        "OCR produced no readable text",
                    )
                normalized = normalize_receipt(document)
            except EvidenceStorageKeyInvalidError as error:
                return await self._persist_failure_in_transaction(
                    session,
                    job,
                    evidence,
                    extraction,
                    PermanentExtractionError(
                        ExtractionErrorCode.INVALID_FINAL_STORAGE_KEY,
                        str(error),
                    ),
                )
            except EvidenceObjectNotFoundError as error:
                return await self._persist_failure_in_transaction(
                    session,
                    job,
                    evidence,
                    extraction,
                    PermanentExtractionError(
                        ExtractionErrorCode.STORAGE_OBJECT_NOT_FOUND,
                        str(error),
                    ),
                )
            except EvidenceVerificationFailedError as error:
                return await self._persist_failure_in_transaction(
                    session,
                    job,
                    evidence,
                    extraction,
                    PermanentExtractionError(
                        ExtractionErrorCode.STORAGE_HASH_MISMATCH,
                        str(error),
                    ),
                )
            except PermanentExtractionError as error:
                return await self._persist_failure_in_transaction(
                    session, job, evidence, extraction, error
                )

            now = datetime.now(UTC)
            evidence.status = EvidenceStatus.EXTRACTED.value
            extraction.status = ExtractionStatus.EXTRACTED.value
            extraction.raw_text = document.raw_text
            extraction.fields_json = normalized.fields_as_json()
            extraction.overall_confidence = normalized.overall_confidence
            extraction.error_code = None
            extraction.completed_at = now
            await BasicDuplicateDetector(session).reevaluate_payment(
                business_id=job.business_id,
                payment_id=job.payment_id,
                trigger_type="extraction.completed",
                trigger_id=extraction.id,
            )
            await self._add_result_events(
                session,
                job=job,
                extraction=extraction,
                evidence=evidence,
                occurred_at=now,
            )
            return ProcessingOutcome.EXTRACTED

    async def _begin(
        self,
        job: EvidenceUploadedJob,
        *,
        engine_version: str,
    ) -> ProcessingOutcome | None:
        async with self._session_factory.begin() as session:
            evidence = await session.scalar(
                select(PaymentEvidenceRecord)
                .where(
                    PaymentEvidenceRecord.business_id == job.business_id,
                    PaymentEvidenceRecord.payment_id == job.payment_id,
                    PaymentEvidenceRecord.id == job.evidence_id,
                )
                .with_for_update()
            )
            if evidence is None:
                return ProcessingOutcome.EVIDENCE_NOT_FOUND
            if evidence.status in (EvidenceStatus.EXTRACTED.value, EvidenceStatus.FAILED.value):
                return ProcessingOutcome.ALREADY_TERMINAL
            if evidence.status not in (
                EvidenceStatus.UPLOADED.value,
                EvidenceStatus.PROCESSING.value,
            ):
                return ProcessingOutcome.ALREADY_TERMINAL

            extraction = await session.scalar(
                select(PaymentEvidenceExtractionRecord).where(
                    PaymentEvidenceExtractionRecord.business_id == job.business_id,
                    PaymentEvidenceExtractionRecord.evidence_id == job.evidence_id,
                )
            )
            now = datetime.now(UTC)
            if extraction is None:
                session.add(
                    PaymentEvidenceExtractionRecord(
                        id=uuid4(),
                        business_id=job.business_id,
                        evidence_id=job.evidence_id,
                        engine=self._engine.name,
                        engine_version=engine_version,
                        status=ExtractionStatus.PROCESSING.value,
                        attempts=1,
                        raw_text=None,
                        fields_json={},
                        overall_confidence=None,
                        error_code=None,
                        started_at=now,
                        completed_at=None,
                        created_at=now,
                    )
                )
            else:
                if extraction.status in (
                    ExtractionStatus.EXTRACTED.value,
                    ExtractionStatus.FAILED.value,
                ):
                    return ProcessingOutcome.ALREADY_TERMINAL
                extraction.attempts += 1
                extraction.engine_version = engine_version
                extraction.started_at = now
            evidence.status = EvidenceStatus.PROCESSING.value
        return None

    async def _finish_failure(
        self,
        job: EvidenceUploadedJob,
        error: PermanentExtractionError,
    ) -> ProcessingOutcome:
        async with self._session_factory.begin() as session:
            evidence, extraction = await self._lock_processing_records(session, job)
            if evidence is None or extraction is None:
                return ProcessingOutcome.EVIDENCE_NOT_FOUND
            if evidence.status in (EvidenceStatus.EXTRACTED.value, EvidenceStatus.FAILED.value):
                return ProcessingOutcome.ALREADY_TERMINAL
            return await self._persist_failure_in_transaction(
                session, job, evidence, extraction, error
            )

    async def _lock_processing_records(
        self,
        session: AsyncSession,
        job: EvidenceUploadedJob,
    ) -> tuple[PaymentEvidenceRecord | None, PaymentEvidenceExtractionRecord | None]:
        evidence = await session.scalar(
            select(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == job.business_id,
                PaymentEvidenceRecord.payment_id == job.payment_id,
                PaymentEvidenceRecord.id == job.evidence_id,
            )
            .with_for_update()
        )
        extraction = await session.scalar(
            select(PaymentEvidenceExtractionRecord)
            .where(
                PaymentEvidenceExtractionRecord.business_id == job.business_id,
                PaymentEvidenceExtractionRecord.evidence_id == job.evidence_id,
            )
            .with_for_update()
        )
        return evidence, extraction

    async def _persist_failure_in_transaction(
        self,
        session: AsyncSession,
        job: EvidenceUploadedJob,
        evidence: PaymentEvidenceRecord,
        extraction: PaymentEvidenceExtractionRecord,
        error: PermanentExtractionError,
    ) -> ProcessingOutcome:
        now = datetime.now(UTC)
        evidence.status = EvidenceStatus.FAILED.value
        extraction.status = ExtractionStatus.FAILED.value
        extraction.raw_text = None
        extraction.fields_json = {
            "payment_method": None,
            "amount": None,
            "currency": None,
            "operation_code": None,
            "recipient": None,
            "occurred_at": None,
        }
        extraction.overall_confidence = 0
        extraction.error_code = error.code.value
        extraction.completed_at = now
        await BasicDuplicateDetector(session).reevaluate_payment(
            business_id=job.business_id,
            payment_id=job.payment_id,
            trigger_type="extraction.completed",
            trigger_id=extraction.id,
        )
        await self._add_result_events(
            session,
            job=job,
            extraction=extraction,
            evidence=evidence,
            occurred_at=now,
        )
        return ProcessingOutcome.FAILED

    async def _add_result_events(
        self,
        session: AsyncSession,
        *,
        job: EvidenceUploadedJob,
        extraction: PaymentEvidenceExtractionRecord,
        evidence: PaymentEvidenceRecord,
        occurred_at: datetime,
    ) -> None:
        actor_user_id = await session.scalar(
            select(AuditEventRecord.actor_user_id)
            .where(
                AuditEventRecord.business_id == job.business_id,
                AuditEventRecord.entity_id == job.evidence_id,
                AuditEventRecord.action == "PAYMENT_EVIDENCE_UPLOADED",
            )
            .order_by(AuditEventRecord.occurred_at)
            .limit(1)
        )
        if actor_user_id is None:
            actor_user_id = await session.scalar(
                select(PaymentRecord.created_by_user_id).where(
                    PaymentRecord.business_id == job.business_id,
                    PaymentRecord.id == evidence.payment_id,
                )
            )
        if actor_user_id is None:
            raise RuntimeError("evidence processing has no causal actor")

        event_payload: dict[str, object] = {
            "business_id": str(job.business_id),
            "payment_id": str(job.payment_id),
            "evidence_id": str(job.evidence_id),
            "extraction_id": str(extraction.id),
            "status": extraction.status,
        }
        audit_after = {
            **event_payload,
            "engine": extraction.engine,
            "engine_version": extraction.engine_version,
            "overall_confidence": extraction.overall_confidence,
            "error_code": extraction.error_code,
        }
        action = (
            "PAYMENT_EVIDENCE_EXTRACTED"
            if extraction.status == ExtractionStatus.EXTRACTED.value
            else "PAYMENT_EVIDENCE_EXTRACTION_FAILED"
        )
        session.add_all(
            [
                AuditEventRecord(
                    business_id=job.business_id,
                    actor_user_id=actor_user_id,
                    entity_type="PaymentEvidence",
                    entity_id=job.evidence_id,
                    action=action,
                    occurred_at=occurred_at,
                    request_id=f"ocr:{job.event_id}",
                    before_json={"status": EvidenceStatus.PROCESSING.value},
                    after_json=audit_after,
                ),
                OutboxEventRecord(
                    business_id=job.business_id,
                    event_type="extraction.completed",
                    aggregate_type="PaymentEvidenceExtraction",
                    aggregate_id=extraction.id,
                    payload=event_payload,
                    occurred_at=occurred_at,
                ),
            ]
        )
