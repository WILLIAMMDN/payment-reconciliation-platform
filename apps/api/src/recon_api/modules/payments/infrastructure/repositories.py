"""Persistence operations for the atomic cash Payment unit."""

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation
from recon_api.modules.payments.infrastructure.models import PaymentAllocationRecord, PaymentRecord


class SqlAlchemyPaymentRepository:
    """Insert cash Payment and allocation using one caller-owned transaction."""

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
