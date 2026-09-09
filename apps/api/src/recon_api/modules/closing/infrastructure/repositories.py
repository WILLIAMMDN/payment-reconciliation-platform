"""PostgreSQL queries for derived cash position and immutable close snapshots."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from recon_api.modules.cash_movements.infrastructure.models import CashMovementRecord
from recon_api.modules.closing.domain.entities import CashClose, CashPosition, ReversalBreakdown
from recon_api.modules.closing.infrastructure.models import CashCloseRecord
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentRecord,
)
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

ZERO = Decimal("0.00")


class SqlAlchemyCashPositionRepository:
    """Derive a Shift cash position from valid committed financial facts."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def calculate(self, shift: ShiftRecord, *, calculated_at: datetime) -> CashPosition:
        cash_payments = await self._cash_payments(shift)
        cash_in, payout, cash_drop = await self._gross_movements(shift)
        reversals = await self._reversals(shift)
        return CashPosition(
            shift_id=shift.id,
            currency=shift.currency,
            opening_cash=shift.opening_cash,
            cash_payments=cash_payments,
            cash_in=cash_in,
            payout=payout,
            cash_drop=cash_drop,
            reversals=reversals,
            calculated_at=calculated_at,
        )

    async def _cash_payments(self, shift: ShiftRecord) -> Decimal:
        amount = await self._session.scalar(
            select(func.coalesce(func.sum(PaymentRecord.amount), ZERO))
            .select_from(PaymentRecord)
            .join(
                PaymentAllocationRecord,
                (PaymentAllocationRecord.payment_id == PaymentRecord.id)
                & (PaymentAllocationRecord.business_id == PaymentRecord.business_id),
            )
            .join(
                SaleRecord,
                (SaleRecord.id == PaymentAllocationRecord.sale_id)
                & (SaleRecord.business_id == PaymentAllocationRecord.business_id),
            )
            .where(
                PaymentRecord.business_id == shift.business_id,
                PaymentRecord.shift_id == shift.id,
                PaymentRecord.method == "CASH",
                PaymentRecord.verification_status == "RECORDED",
                PaymentRecord.currency == shift.currency,
                PaymentAllocationRecord.allocated_amount == PaymentRecord.amount,
                PaymentAllocationRecord.currency == PaymentRecord.currency,
                SaleRecord.shift_id == shift.id,
                SaleRecord.total_amount == PaymentAllocationRecord.allocated_amount,
                SaleRecord.currency == PaymentRecord.currency,
            )
        )
        return amount if amount is not None else ZERO

    async def _gross_movements(self, shift: ShiftRecord) -> tuple[Decimal, Decimal, Decimal]:
        row = (
            await self._session.execute(
                select(
                    func.coalesce(
                        func.sum(
                            case(
                                (CashMovementRecord.type == "CASH_IN", CashMovementRecord.amount),
                                else_=ZERO,
                            )
                        ),
                        ZERO,
                    ),
                    func.coalesce(
                        func.sum(
                            case(
                                (CashMovementRecord.type == "PAYOUT", CashMovementRecord.amount),
                                else_=ZERO,
                            )
                        ),
                        ZERO,
                    ),
                    func.coalesce(
                        func.sum(
                            case(
                                (CashMovementRecord.type == "CASH_DROP", CashMovementRecord.amount),
                                else_=ZERO,
                            )
                        ),
                        ZERO,
                    ),
                ).where(
                    CashMovementRecord.business_id == shift.business_id,
                    CashMovementRecord.shift_id == shift.id,
                    CashMovementRecord.currency == shift.currency,
                )
            )
        ).one()
        return row[0], row[1], row[2]

    async def _reversals(self, shift: ShiftRecord) -> ReversalBreakdown:
        target = aliased(CashMovementRecord)
        row = (
            await self._session.execute(
                select(
                    func.coalesce(
                        func.sum(
                            case((target.type == "CASH_IN", CashMovementRecord.amount), else_=ZERO)
                        ),
                        ZERO,
                    ),
                    func.coalesce(
                        func.sum(
                            case((target.type == "PAYOUT", CashMovementRecord.amount), else_=ZERO)
                        ),
                        ZERO,
                    ),
                    func.coalesce(
                        func.sum(
                            case(
                                (target.type == "CASH_DROP", CashMovementRecord.amount), else_=ZERO
                            )
                        ),
                        ZERO,
                    ),
                )
                .select_from(CashMovementRecord)
                .join(target, target.id == CashMovementRecord.reverses_cash_movement_id)
                .where(
                    CashMovementRecord.business_id == shift.business_id,
                    CashMovementRecord.shift_id == shift.id,
                    CashMovementRecord.type == "REVERSAL",
                    CashMovementRecord.currency == shift.currency,
                    target.business_id == shift.business_id,
                    target.shift_id == shift.id,
                    target.currency == shift.currency,
                )
            )
        ).one()
        return ReversalBreakdown(cash_in=row[0], payout=row[1], cash_drop=row[2])


class SqlAlchemyCashCloseRepository:
    """Insert and tenant-scope one immutable close per Shift."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, close: CashClose) -> CashClose:
        record = CashCloseRecord.from_entity(close)
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def get_by_shift(self, business_id: UUID, shift_id: UUID) -> CashClose | None:
        record = await self._session.scalar(
            select(CashCloseRecord).where(
                CashCloseRecord.business_id == business_id,
                CashCloseRecord.shift_id == shift_id,
            )
        )
        return record.to_entity() if record is not None else None
