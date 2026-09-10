"""Tenant-scoped evidence and extraction read queries."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.extraction.domain.errors import (
    EvidenceNotFoundError,
    ExtractionNotFoundError,
)
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.payments.application.use_cases import evidence_response
from recon_api.modules.payments.domain.errors import PaymentNotFoundError
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord, PaymentRecord


class EvidenceQueries:
    """Read evidence only after validating the active Business boundary."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_for_payment(
        self, *, business_id: UUID, payment_id: UUID
    ) -> list[dict[str, object]]:
        payment_exists = await self._session.scalar(
            select(PaymentRecord.id).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        if payment_exists is None:
            raise PaymentNotFoundError(payment_id)
        records = await self._session.scalars(
            select(PaymentEvidenceRecord)
            .where(
                PaymentEvidenceRecord.business_id == business_id,
                PaymentEvidenceRecord.payment_id == payment_id,
            )
            .order_by(PaymentEvidenceRecord.created_at, PaymentEvidenceRecord.id)
        )
        return [evidence_response(record.to_entity()) for record in records.all()]

    async def get_extraction(
        self,
        *,
        business_id: UUID,
        payment_id: UUID,
        evidence_id: UUID,
    ) -> dict[str, object]:
        payment_exists = await self._session.scalar(
            select(PaymentRecord.id).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        if payment_exists is None:
            raise PaymentNotFoundError(payment_id)
        evidence_exists = await self._session.scalar(
            select(PaymentEvidenceRecord.id).where(
                PaymentEvidenceRecord.business_id == business_id,
                PaymentEvidenceRecord.payment_id == payment_id,
                PaymentEvidenceRecord.id == evidence_id,
            )
        )
        if evidence_exists is None:
            raise EvidenceNotFoundError
        extraction = await self._session.scalar(
            select(PaymentEvidenceExtractionRecord).where(
                PaymentEvidenceExtractionRecord.business_id == business_id,
                PaymentEvidenceExtractionRecord.evidence_id == evidence_id,
            )
        )
        if extraction is None:
            raise ExtractionNotFoundError
        return {
            "evidence_id": str(extraction.evidence_id),
            "status": extraction.status,
            "engine": extraction.engine,
            "engine_version": extraction.engine_version,
            "fields": extraction.fields_json,
            "overall_confidence": extraction.overall_confidence,
            "error_code": extraction.error_code,
            "created_at": extraction.created_at,
            "completed_at": extraction.completed_at,
        }
