"""Bounded PostgreSQL queries supporting conservative duplicate detection."""

from collections import defaultdict
from typing import Any
from uuid import UUID

from sqlalchemy import JSON, and_, cast, func, or_, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.extraction.domain.models import ExtractionErrorCode
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.payments.domain.duplicates import AuthoritativeFields
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord

_INTEGRITY_ERRORS = frozenset(
    {
        ExtractionErrorCode.STORAGE_HASH_MISMATCH.value,
        ExtractionErrorCode.INVALID_FINAL_STORAGE_KEY.value,
        ExtractionErrorCode.STORAGE_OBJECT_NOT_FOUND.value,
    }
)


class EvidenceSnapshot:
    """One final evidence hash and its latest authoritative normalized fields."""

    __slots__ = ("fields", "sha256")

    def __init__(
        self,
        sha256: str,
        fields: dict[str, Any] | None,
        extraction_error_code: str | None,
    ) -> None:
        self.sha256 = sha256 if extraction_error_code not in _INTEGRITY_ERRORS else None
        self.fields = AuthoritativeFields.from_json(fields) if fields else None


class DuplicateEvidenceRepository:
    """Find only same-hash or same-exact-triple peers inside one Business."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def serialize_business(self, business_id: UUID) -> None:
        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": f"payment-duplicate-detection:{business_id}"},
        )

    async def load_snapshots(
        self,
        business_id: UUID,
        payment_ids: set[UUID],
    ) -> dict[UUID, list[EvidenceSnapshot]]:
        grouped: defaultdict[UUID, list[EvidenceSnapshot]] = defaultdict(list)
        if not payment_ids:
            return grouped
        latest = self._latest_reviews()
        effective_fields = cast(
            func.coalesce(
                latest.c.effective_fields_json,
                PaymentEvidenceExtractionRecord.fields_json,
            ),
            JSON,
        )
        rows = await self._session.execute(
            select(
                PaymentEvidenceRecord.payment_id,
                PaymentEvidenceRecord.sha256,
                effective_fields.label("effective_fields"),
                PaymentEvidenceExtractionRecord.error_code,
            )
            .outerjoin(
                PaymentEvidenceExtractionRecord,
                and_(
                    PaymentEvidenceExtractionRecord.business_id
                    == PaymentEvidenceRecord.business_id,
                    PaymentEvidenceExtractionRecord.evidence_id == PaymentEvidenceRecord.id,
                ),
            )
            .outerjoin(latest, latest.c.evidence_id == PaymentEvidenceRecord.id)
            .where(
                PaymentEvidenceRecord.business_id == business_id,
                PaymentEvidenceRecord.payment_id.in_(payment_ids),
            )
        )
        for row_payment_id, sha256, fields, error_code in rows:
            grouped[row_payment_id].append(EvidenceSnapshot(sha256, fields, error_code))
        return grouped

    async def existing_candidates(
        self, business_id: UUID, payment_id: UUID
    ) -> dict[UUID, PaymentDuplicateCandidateRecord]:
        records = await self._session.scalars(
            select(PaymentDuplicateCandidateRecord).where(
                PaymentDuplicateCandidateRecord.business_id == business_id,
                or_(
                    PaymentDuplicateCandidateRecord.payment_a_id == payment_id,
                    PaymentDuplicateCandidateRecord.payment_b_id == payment_id,
                ),
            )
        )
        result: dict[UUID, PaymentDuplicateCandidateRecord] = {}
        for record in records:
            other_id = (
                record.payment_b_id if record.payment_a_id == payment_id else record.payment_a_id
            )
            result[other_id] = record
        return result

    async def discover_candidate_payments(
        self,
        *,
        business_id: UUID,
        payment_id: UUID,
        snapshots: list[EvidenceSnapshot],
    ) -> set[UUID]:
        sha256_values = {snapshot.sha256 for snapshot in snapshots if snapshot.sha256 is not None}
        triples = {
            snapshot.fields.exact_triple
            for snapshot in snapshots
            if snapshot.fields is not None and snapshot.fields.exact_triple is not None
        }
        conditions: list[Any] = []
        if sha256_values:
            conditions.append(
                and_(
                    PaymentEvidenceRecord.sha256.in_(sha256_values),
                    or_(
                        PaymentEvidenceExtractionRecord.error_code.is_(None),
                        PaymentEvidenceExtractionRecord.error_code.not_in(_INTEGRITY_ERRORS),
                    ),
                )
            )

        latest = self._latest_reviews()
        effective_fields = cast(
            func.coalesce(
                latest.c.effective_fields_json,
                PaymentEvidenceExtractionRecord.fields_json,
            ),
            JSONB,
        )
        method_value = func.lower(
            func.btrim(effective_fields["payment_method"]["value"].as_string())
        )
        amount_value = func.btrim(effective_fields["amount"]["value"].as_string())
        currency_value = func.lower(func.btrim(effective_fields["currency"]["value"].as_string()))
        for method, amount, currency in triples:
            conditions.append(
                and_(
                    method_value == method,
                    amount_value == f"{amount:.2f}",
                    currency_value == currency,
                )
            )
        if not conditions:
            return set()

        rows = await self._session.scalars(
            select(PaymentEvidenceRecord.payment_id)
            .outerjoin(
                PaymentEvidenceExtractionRecord,
                and_(
                    PaymentEvidenceExtractionRecord.business_id
                    == PaymentEvidenceRecord.business_id,
                    PaymentEvidenceExtractionRecord.evidence_id == PaymentEvidenceRecord.id,
                ),
            )
            .outerjoin(latest, latest.c.evidence_id == PaymentEvidenceRecord.id)
            .where(
                PaymentEvidenceRecord.business_id == business_id,
                PaymentEvidenceRecord.payment_id != payment_id,
                or_(*conditions),
            )
            .distinct()
        )
        return set(rows)

    @staticmethod
    def _latest_reviews() -> Any:
        ranked = select(
            PaymentEvidenceReviewRecord.evidence_id.label("evidence_id"),
            PaymentEvidenceReviewRecord.effective_fields_json.label("effective_fields_json"),
            func.row_number()
            .over(
                partition_by=PaymentEvidenceReviewRecord.evidence_id,
                order_by=PaymentEvidenceReviewRecord.revision.desc(),
            )
            .label("rank"),
        ).subquery()
        return (
            select(ranked.c.evidence_id, ranked.c.effective_fields_json)
            .where(ranked.c.rank == 1)
            .subquery()
        )
