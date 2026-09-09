"""Atomic cash Payment and full-allocation command."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import (
    CurrencyMismatchError,
    ShiftNotOpenError,
)
from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation
from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentVerificationStatus
from recon_api.modules.payments.domain.errors import (
    PaymentAmountMismatchError,
    SaleAlreadyAllocatedError,
)
from recon_api.modules.payments.infrastructure.repositories import SqlAlchemyPaymentRepository
from recon_api.modules.sales.domain.errors import SaleNotFoundError
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


def payment_response(
    payment: Payment,
    allocation: PaymentAllocation,
) -> dict[str, Any]:
    """Build the canonical nested cash Payment response."""
    return {
        "id": str(payment.id),
        "business_id": str(payment.business_id),
        "shift_id": str(payment.shift_id),
        "created_by_user_id": str(payment.created_by_user_id),
        "method": payment.method.value,
        "amount": f"{payment.amount:.2f}",
        "currency": payment.currency,
        "verification_status": payment.verification_status.value,
        "occurred_at": payment.occurred_at.isoformat().replace("+00:00", "Z"),
        "created_at": payment.created_at.isoformat().replace("+00:00", "Z"),
        "allocation": {
            "payment_id": str(allocation.payment_id),
            "sale_id": str(allocation.sale_id),
            "allocated_amount": f"{allocation.allocated_amount:.2f}",
            "currency": allocation.currency,
        },
    }


class RecordCashPayment:
    """Create one RECORDED cash Payment and one equal allocation atomically."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        sale_id: UUID,
        method: PaymentMethod,
        amount: Decimal,
        currency: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="RECORD_CASH_PAYMENT",
            target_id=str(sale_id),
            actor_user_id=actor_user_id,
            payload={
                "sale_id": str(sale_id),
                "method": method.value,
                "amount": f"{amount:.2f}",
                "currency": currency,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        sale = await self._session.scalar(
            select(SaleRecord).where(
                SaleRecord.business_id == business_id,
                SaleRecord.id == sale_id,
            )
        )
        if sale is None:
            raise SaleNotFoundError(sale_id)
        shift = await self._session.scalar(
            select(ShiftRecord)
            .where(
                ShiftRecord.business_id == business_id,
                ShiftRecord.id == sale.shift_id,
            )
            .with_for_update()
        )
        if shift is None:
            raise SaleNotFoundError(sale_id)
        if shift.status != ShiftStatus.OPEN.value:
            raise ShiftNotOpenError

        sale = await self._session.scalar(
            select(SaleRecord).where(
                SaleRecord.business_id == business_id,
                SaleRecord.id == sale_id,
            )
        )
        if sale is None or sale.shift_id != shift.id:
            raise SaleNotFoundError(sale_id)
        if currency != business_currency or currency != shift.currency or currency != sale.currency:
            raise CurrencyMismatchError
        if amount != sale.total_amount:
            raise PaymentAmountMismatchError

        repository = SqlAlchemyPaymentRepository(self._session)
        if await repository.sale_has_allocation(business_id, sale_id):
            raise SaleAlreadyAllocatedError
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        now = datetime.now(UTC)
        payment = await repository.create_payment(
            Payment(
                id=uuid4(),
                business_id=business_id,
                shift_id=shift.id,
                created_by_user_id=actor_user_id,
                method=PaymentMethod.CASH,
                amount=amount,
                currency=currency,
                verification_status=PaymentVerificationStatus.RECORDED,
                occurred_at=now,
                created_at=now,
            )
        )
        allocation = await repository.create_allocation(
            business_id=business_id,
            allocation=PaymentAllocation(
                payment_id=payment.id,
                sale_id=sale_id,
                allocated_amount=amount,
                currency=currency,
            ),
        )
        body = payment_response(payment, allocation)
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="Payment",
            entity_id=payment.id,
            action="CASH_PAYMENT_RECORDED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="Payment",
            result_entity_id=payment.id,
        )
        return body
