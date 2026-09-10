"""Human evidence review commands and tenant-safe read queries."""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.extraction.domain.errors import (
    EvidenceNotFoundError,
    ExtractionNotFoundError,
)
from recon_api.modules.extraction.domain.models import ExtractionErrorCode, ExtractionStatus
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.payments.application.duplicate_detection import BasicDuplicateDetector
from recon_api.modules.payments.application.ports import StoragePort
from recon_api.modules.payments.domain.enums import EvidenceStatus
from recon_api.modules.payments.domain.errors import (
    EvidenceReviewNotAllowedError,
    EvidenceStorageKeyInvalidError,
    EvidenceViewNotAllowedError,
    PaymentNotFoundError,
)
from recon_api.modules.payments.domain.reviews import (
    apply_review_corrections,
    effective_fields_from_ocr,
)
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord, PaymentRecord
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.payments.infrastructure.storage import validate_storage_key

EVIDENCE_VIEW_TTL_SECONDS = 300
_REVIEWABLE_FAILURES = frozenset(
    {
        ExtractionErrorCode.OCR_NO_TEXT.value,
        ExtractionErrorCode.OCR_TIMEOUT.value,
        ExtractionErrorCode.OCR_ENGINE_ERROR.value,
        ExtractionErrorCode.OCR_ENGINE_UNAVAILABLE.value,
    }
)


def _timestamp(value: datetime) -> str:
    normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return normalized.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _review_response(review: PaymentEvidenceReviewRecord) -> dict[str, Any]:
    return {
        "review_id": str(review.id),
        "evidence_id": str(review.evidence_id),
        "extraction_id": str(review.extraction_id),
        "revision": review.revision,
        "corrections": review.corrections_json,
        "effective_fields": review.effective_fields_json,
        "reason": review.reason,
        "reviewed_by_user_id": str(review.reviewed_by_user_id),
        "created_at": _timestamp(review.created_at),
    }


async def _require_payment(
    session: AsyncSession, business_id: UUID, payment_id: UUID
) -> PaymentRecord:
    payment = await session.scalar(
        select(PaymentRecord).where(
            PaymentRecord.business_id == business_id,
            PaymentRecord.id == payment_id,
        )
    )
    if payment is None:
        raise PaymentNotFoundError(payment_id)
    return payment


async def _require_evidence(
    session: AsyncSession,
    *,
    business_id: UUID,
    payment_id: UUID,
    evidence_id: UUID,
    lock: bool = False,
) -> PaymentEvidenceRecord:
    statement = select(PaymentEvidenceRecord).where(
        PaymentEvidenceRecord.business_id == business_id,
        PaymentEvidenceRecord.payment_id == payment_id,
        PaymentEvidenceRecord.id == evidence_id,
    )
    if lock:
        statement = statement.with_for_update()
    evidence = await session.scalar(statement)
    if evidence is None:
        raise EvidenceNotFoundError
    return evidence


class ReviewPaymentEvidence:
    """Append one serialized review plus audit/outbox/idempotency facts atomically."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        payment_id: UUID,
        evidence_id: UUID,
        corrections: dict[str, str | None],
        reason: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="REVIEW_PAYMENT_EVIDENCE",
            target_id=str(evidence_id),
            actor_user_id=actor_user_id,
            payload={
                "payment_id": str(payment_id),
                "corrections": json.dumps(corrections, sort_keys=True, separators=(",", ":")),
                "reason": reason,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        await _require_payment(self._session, business_id, payment_id)
        evidence = await _require_evidence(
            self._session,
            business_id=business_id,
            payment_id=payment_id,
            evidence_id=evidence_id,
            lock=True,
        )
        extraction = await self._session.scalar(
            select(PaymentEvidenceExtractionRecord).where(
                PaymentEvidenceExtractionRecord.business_id == business_id,
                PaymentEvidenceExtractionRecord.evidence_id == evidence_id,
            )
        )
        if extraction is None:
            raise ExtractionNotFoundError
        self._validate_eligibility(evidence, extraction)

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        latest = await self._session.scalar(
            select(PaymentEvidenceReviewRecord)
            .where(
                PaymentEvidenceReviewRecord.business_id == business_id,
                PaymentEvidenceReviewRecord.evidence_id == evidence_id,
            )
            .order_by(PaymentEvidenceReviewRecord.revision.desc())
            .limit(1)
        )
        previous_fields = (
            latest.effective_fields_json
            if latest is not None
            else effective_fields_from_ocr(extraction.fields_json)
        )
        effective_fields = apply_review_corrections(previous_fields, corrections)
        revision = 1 if latest is None else latest.revision + 1
        now = datetime.now(UTC)
        review = PaymentEvidenceReviewRecord(
            id=uuid4(),
            business_id=business_id,
            evidence_id=evidence_id,
            extraction_id=extraction.id,
            revision=revision,
            reviewed_by_user_id=actor_user_id,
            corrections_json=corrections,
            effective_fields_json=effective_fields,
            reason=reason,
            created_at=now,
        )
        self._session.add(review)
        evidence.status = EvidenceStatus.REVIEWED.value
        body = _review_response(review)
        event_metadata: dict[str, object] = {
            "business_id": str(business_id),
            "payment_id": str(payment_id),
            "evidence_id": str(evidence_id),
            "extraction_id": str(extraction.id),
            "review_id": str(review.id),
            "revision": revision,
        }
        self._session.add_all(
            [
                AuditEventRecord(
                    business_id=business_id,
                    actor_user_id=actor_user_id,
                    entity_type="PaymentEvidence",
                    entity_id=evidence_id,
                    action="PAYMENT_EVIDENCE_REVIEWED",
                    occurred_at=now,
                    request_id=request_id,
                    before_json={
                        "evidence_id": str(evidence_id),
                        "extraction_id": str(extraction.id),
                        "effective_fields": previous_fields,
                    },
                    after_json={**event_metadata, "effective_fields": effective_fields},
                ),
                OutboxEventRecord(
                    business_id=business_id,
                    event_type="evidence.reviewed",
                    aggregate_type="PaymentEvidence",
                    aggregate_id=evidence_id,
                    payload=event_metadata,
                    occurred_at=now,
                ),
            ]
        )
        await BasicDuplicateDetector(self._session).reevaluate_payment(
            business_id=business_id,
            payment_id=payment_id,
            trigger_type="evidence.reviewed",
            trigger_id=review.id,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="PaymentEvidenceReview",
            result_entity_id=review.id,
        )
        return body

    @staticmethod
    def _validate_eligibility(
        evidence: PaymentEvidenceRecord,
        extraction: PaymentEvidenceExtractionRecord,
    ) -> None:
        if evidence.status not in {
            EvidenceStatus.EXTRACTED.value,
            EvidenceStatus.FAILED.value,
            EvidenceStatus.REVIEWED.value,
        }:
            raise EvidenceReviewNotAllowedError
        if extraction.status == ExtractionStatus.EXTRACTED.value:
            return
        if (
            extraction.status == ExtractionStatus.FAILED.value
            and extraction.error_code in _REVIEWABLE_FAILURES
        ):
            return
        raise EvidenceReviewNotAllowedError


class EvidenceReviewQueries:
    """Tenant-safe review history and short-lived evidence viewing."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_reviews(
        self, *, business_id: UUID, payment_id: UUID, evidence_id: UUID
    ) -> list[dict[str, Any]]:
        await _require_payment(self._session, business_id, payment_id)
        await _require_evidence(
            self._session,
            business_id=business_id,
            payment_id=payment_id,
            evidence_id=evidence_id,
        )
        reviews = await self._session.scalars(
            select(PaymentEvidenceReviewRecord)
            .where(
                PaymentEvidenceReviewRecord.business_id == business_id,
                PaymentEvidenceReviewRecord.evidence_id == evidence_id,
            )
            .order_by(PaymentEvidenceReviewRecord.revision)
        )
        return [_review_response(review) for review in reviews.all()]

    async def create_view_intent(
        self,
        *,
        business_id: UUID,
        payment_id: UUID,
        evidence_id: UUID,
        storage: StoragePort,
        ttl_seconds: int = EVIDENCE_VIEW_TTL_SECONDS,
    ) -> dict[str, str]:
        await _require_payment(self._session, business_id, payment_id)
        evidence = await _require_evidence(
            self._session,
            business_id=business_id,
            payment_id=payment_id,
            evidence_id=evidence_id,
        )
        try:
            validate_storage_key(
                evidence.storage_key,
                expected_business_id=business_id,
                expected_payment_id=payment_id,
                allowed_categories=("evidence",),
            )
        except EvidenceStorageKeyInvalidError as error:
            raise EvidenceViewNotAllowedError from error
        now = datetime.now(UTC)
        return {
            "read_url": storage.generate_presigned_read_url(
                storage_key=evidence.storage_key,
                expires_in_seconds=ttl_seconds,
            ),
            "expires_at": _timestamp(now + timedelta(seconds=ttl_seconds)),
        }
