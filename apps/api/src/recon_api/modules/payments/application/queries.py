"""Tenant-safe Payment and duplicate candidate read queries."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.payments.application.use_cases import payment_response
from recon_api.modules.payments.domain.enums import (
    EvidenceStatus,
    PaymentEvidenceSummaryStatus,
    PaymentMethod,
    PaymentSource,
)
from recon_api.modules.payments.domain.errors import PaymentNotFoundError
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)


def _timestamp(value: datetime) -> str:
    normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return normalized.astimezone(UTC).isoformat().replace("+00:00", "Z")


class PaymentQueries:
    """Read Payments and their conservative duplicate explanations."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_payment(self, *, business_id: UUID, payment_id: UUID) -> dict[str, Any]:
        payment = await self._require_payment(business_id, payment_id)
        allocation = await self._session.scalar(
            select(PaymentAllocationRecord).where(
                PaymentAllocationRecord.business_id == business_id,
                PaymentAllocationRecord.payment_id == payment_id,
            )
        )
        body = payment_response(
            payment.to_entity(), allocation.to_entity() if allocation is not None else None
        )
        evidence_count, status_rank = (
            await self._session.execute(
                select(
                    func.count(PaymentEvidenceRecord.id),
                    func.coalesce(func.max(self._evidence_status_rank()), 0),
                ).where(
                    PaymentEvidenceRecord.business_id == business_id,
                    PaymentEvidenceRecord.payment_id == payment_id,
                )
            )
        ).one()
        return self._with_evidence_summary(body, int(evidence_count), int(status_rank))

    async def list_payments(
        self,
        *,
        business_id: UUID,
        limit: int,
        offset: int,
        source: PaymentSource | None = None,
        method: PaymentMethod | None = None,
    ) -> list[dict[str, Any]]:
        """Return a bounded newest-first Payment history for one Business."""
        evidence = self.evidence_summary_subquery(business_id)
        statement = (
            select(PaymentRecord, PaymentAllocationRecord, evidence.c.count, evidence.c.status_rank)
            .outerjoin(
                PaymentAllocationRecord,
                (PaymentAllocationRecord.business_id == PaymentRecord.business_id)
                & (PaymentAllocationRecord.payment_id == PaymentRecord.id),
            )
            .outerjoin(evidence, evidence.c.payment_id == PaymentRecord.id)
            .where(PaymentRecord.business_id == business_id)
        )
        if source is not None:
            statement = statement.where(PaymentRecord.source == source.value)
        if method is not None:
            statement = statement.where(PaymentRecord.method == method.value)
        rows = (
            await self._session.execute(
                statement.order_by(PaymentRecord.occurred_at.desc(), PaymentRecord.id.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
        return [
            self._with_evidence_summary(
                payment_response(
                    payment.to_entity(), allocation.to_entity() if allocation is not None else None
                ),
                int(evidence_count or 0),
                int(status_rank or 0),
            )
            for payment, allocation, evidence_count, status_rank in rows
        ]

    async def list_for_sale(
        self,
        *,
        business_id: UUID,
        sale_id: UUID,
    ) -> list[dict[str, Any]]:
        """Return Payments allocated to a tenant-scoped Sale."""
        evidence = self.evidence_summary_subquery(business_id)
        rows = (
            await self._session.execute(
                select(
                    PaymentRecord,
                    PaymentAllocationRecord,
                    evidence.c.count,
                    evidence.c.status_rank,
                )
                .join(
                    PaymentAllocationRecord,
                    (PaymentAllocationRecord.business_id == PaymentRecord.business_id)
                    & (PaymentAllocationRecord.payment_id == PaymentRecord.id),
                )
                .outerjoin(evidence, evidence.c.payment_id == PaymentRecord.id)
                .where(
                    PaymentRecord.business_id == business_id,
                    PaymentAllocationRecord.business_id == business_id,
                    PaymentAllocationRecord.sale_id == sale_id,
                )
                .order_by(PaymentRecord.occurred_at.asc(), PaymentRecord.id.asc())
            )
        ).all()
        return [
            self._with_evidence_summary(
                payment_response(payment.to_entity(), allocation.to_entity()),
                int(evidence_count or 0),
                int(status_rank or 0),
            )
            for payment, allocation, evidence_count, status_rank in rows
        ]

    @staticmethod
    def _evidence_status_rank() -> Any:
        return case(
            (PaymentEvidenceRecord.status == EvidenceStatus.FAILED.value, 6),
            (PaymentEvidenceRecord.status == EvidenceStatus.REVIEWED.value, 5),
            (PaymentEvidenceRecord.status == EvidenceStatus.EXTRACTED.value, 4),
            (PaymentEvidenceRecord.status == EvidenceStatus.PROCESSING.value, 3),
            (PaymentEvidenceRecord.status == EvidenceStatus.UPLOADED.value, 2),
            else_=0,
        )

    @classmethod
    def evidence_summary_subquery(cls, business_id: UUID) -> Any:
        return (
            select(
                PaymentEvidenceRecord.payment_id.label("payment_id"),
                func.count(PaymentEvidenceRecord.id).label("count"),
                func.max(cls._evidence_status_rank()).label("status_rank"),
                func.max(
                    case(
                        (
                            PaymentEvidenceRecord.status == EvidenceStatus.PROCESSING.value,
                            1,
                        ),
                        else_=0,
                    )
                ).label("has_processing"),
                func.max(
                    case(
                        (PaymentEvidenceRecord.status == EvidenceStatus.FAILED.value, 1),
                        else_=0,
                    )
                ).label("has_failed"),
            )
            .where(PaymentEvidenceRecord.business_id == business_id)
            .group_by(PaymentEvidenceRecord.payment_id)
            .subquery()
        )

    @staticmethod
    def _with_evidence_summary(
        body: dict[str, Any], evidence_count: int = 0, status_rank: int = 0
    ) -> dict[str, Any]:
        statuses = {
            0: PaymentEvidenceSummaryStatus.PENDING_UPLOAD,
            2: PaymentEvidenceSummaryStatus.UPLOADED,
            3: PaymentEvidenceSummaryStatus.PROCESSING,
            4: PaymentEvidenceSummaryStatus.EXTRACTED,
            5: PaymentEvidenceSummaryStatus.REVIEWED,
            6: PaymentEvidenceSummaryStatus.NEEDS_REVIEW,
        }
        body["evidence_count"] = evidence_count
        body["evidence_status"] = statuses[status_rank].value
        return body

    async def list_duplicate_candidates(
        self, *, business_id: UUID, payment_id: UUID
    ) -> list[dict[str, Any]]:
        await self._require_payment(business_id, payment_id)
        candidates = await self._session.scalars(
            select(PaymentDuplicateCandidateRecord)
            .where(
                PaymentDuplicateCandidateRecord.business_id == business_id,
                or_(
                    PaymentDuplicateCandidateRecord.payment_a_id == payment_id,
                    PaymentDuplicateCandidateRecord.payment_b_id == payment_id,
                ),
            )
            .order_by(
                PaymentDuplicateCandidateRecord.created_at,
                PaymentDuplicateCandidateRecord.id,
            )
        )
        return [
            {
                "candidate_id": str(candidate.id),
                "related_payment_id": str(
                    candidate.payment_b_id
                    if candidate.payment_a_id == payment_id
                    else candidate.payment_a_id
                ),
                "signals": candidate.signals_json,
                "detected_at": _timestamp(candidate.created_at),
                "status": candidate.status,
            }
            for candidate in candidates
        ]

    async def _require_payment(self, business_id: UUID, payment_id: UUID) -> PaymentRecord:
        payment = await self._session.scalar(
            select(PaymentRecord).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        if payment is None:
            raise PaymentNotFoundError(payment_id)
        return payment
