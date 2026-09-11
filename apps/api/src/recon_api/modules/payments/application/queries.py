"""Tenant-safe Payment and duplicate candidate read queries."""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.payments.application.use_cases import payment_response
from recon_api.modules.payments.domain.errors import PaymentNotFoundError
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import PaymentAllocationRecord, PaymentRecord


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
        if allocation is None:
            raise PaymentNotFoundError(payment_id)
        return payment_response(payment.to_entity(), allocation.to_entity())

    async def list_payments(
        self,
        *,
        business_id: UUID,
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        """Return a bounded newest-first Payment history for one Business."""
        rows = (
            await self._session.execute(
                select(PaymentRecord, PaymentAllocationRecord)
                .join(
                    PaymentAllocationRecord,
                    (PaymentAllocationRecord.business_id == PaymentRecord.business_id)
                    & (PaymentAllocationRecord.payment_id == PaymentRecord.id),
                )
                .where(PaymentRecord.business_id == business_id)
                .order_by(PaymentRecord.occurred_at.desc(), PaymentRecord.id.desc())
                .limit(limit)
                .offset(offset)
            )
        ).all()
        return [
            payment_response(payment.to_entity(), allocation.to_entity())
            for payment, allocation in rows
        ]

    async def list_for_sale(
        self,
        *,
        business_id: UUID,
        sale_id: UUID,
    ) -> list[dict[str, Any]]:
        """Return Payments allocated to a tenant-scoped Sale."""
        rows = (
            await self._session.execute(
                select(PaymentRecord, PaymentAllocationRecord)
                .join(
                    PaymentAllocationRecord,
                    (PaymentAllocationRecord.business_id == PaymentRecord.business_id)
                    & (PaymentAllocationRecord.payment_id == PaymentRecord.id),
                )
                .where(
                    PaymentRecord.business_id == business_id,
                    PaymentAllocationRecord.business_id == business_id,
                    PaymentAllocationRecord.sale_id == sale_id,
                )
                .order_by(PaymentRecord.occurred_at.asc(), PaymentRecord.id.asc())
            )
        ).all()
        return [
            payment_response(payment.to_entity(), allocation.to_entity())
            for payment, allocation in rows
        ]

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
