"""Persistence operations for Payment, allocation, and evidence transaction units."""

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation, PaymentEvidence
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)


class SqlAlchemyPaymentRepository:
    """Insert payment, allocation, and evidence using one caller-owned transaction."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def sale_has_allocation(self, business_id: UUID, sale_id: UUID) -> bool:
        return bool(
            await self._session.scalar(
                select(
                    exists().where(
                        PaymentAllocationRecord.business_id == business_id,
                        PaymentAllocationRecord.sale_id == sale_id,
                    )
                )
            )
        )

    async def get_payment_in_business(self, business_id: UUID, payment_id: UUID) -> Payment | None:
        record = await self._session.scalar(
            select(PaymentRecord).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        return record.to_entity() if record is not None else None

    async def get_by_client_capture_id(
        self, business_id: UUID, client_capture_id: UUID
    ) -> Payment | None:
        record = await self._session.scalar(
            select(PaymentRecord).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.client_capture_id == client_capture_id,
            )
        )
        return record.to_entity() if record is not None else None

    async def create_payment(self, payment: Payment) -> Payment:
        record = PaymentRecord(
            id=payment.id,
            business_id=payment.business_id,
            shift_id=payment.shift_id,
            created_by_user_id=payment.created_by_user_id,
            method=payment.method.value,
            amount=payment.amount,
            currency=payment.currency,
            verification_status=payment.verification_status.value,
            duplicate_status=payment.duplicate_status.value,
            source=payment.source.value,
            client_capture_id=payment.client_capture_id,
            external_sale_id=payment.external_sale_id,
            occurred_at=payment.occurred_at,
            created_at=payment.created_at,
        )
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def create_allocation(
        self,
        *,
        business_id: UUID,
        allocation: PaymentAllocation,
    ) -> PaymentAllocation:
        record = PaymentAllocationRecord(
            payment_id=allocation.payment_id,
            business_id=business_id,
            sale_id=allocation.sale_id,
            allocated_amount=allocation.allocated_amount,
            currency=allocation.currency,
        )
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def create_evidence(self, evidence: PaymentEvidence) -> PaymentEvidence:
        record = PaymentEvidenceRecord(
            id=evidence.id,
            business_id=evidence.business_id,
            payment_id=evidence.payment_id,
            storage_key=evidence.storage_key,
            sha256=evidence.sha256,
            mime_type=evidence.mime_type,
            size_bytes=evidence.size_bytes,
            evidence_type=evidence.evidence_type.value,
            capture_source=evidence.capture_source.value,
            status=evidence.status.value,
            captured_at=evidence.captured_at,
            created_at=evidence.created_at,
        )
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def get_evidence_by_storage_key(
        self, business_id: UUID, storage_key: str
    ) -> PaymentEvidence | None:
        statement = select(PaymentEvidenceRecord).where(
            PaymentEvidenceRecord.business_id == business_id,
            PaymentEvidenceRecord.storage_key == storage_key,
        )
        record = await self._session.scalar(statement)
        return record.to_entity() if record is not None else None
