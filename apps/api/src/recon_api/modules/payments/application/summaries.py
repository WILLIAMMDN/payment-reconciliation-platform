"""Tenant-scoped digital reconciliation projections over Payment declarations."""

from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.payments.application.queries import PaymentQueries
from recon_api.modules.payments.domain.enums import DuplicateStatus, PaymentMethod
from recon_api.modules.payments.domain.errors import InvalidDigitalSummaryPeriodError
from recon_api.modules.payments.infrastructure.models import PaymentRecord

_DIGITAL_METHODS = (
    PaymentMethod.YAPE,
    PaymentMethod.PLIN,
    PaymentMethod.BANK_TRANSFER,
)
_ZERO = Decimal("0.00")
_MAX_PERIOD = timedelta(days=366)


def _method_summary(method: PaymentMethod, count: int, amount: Decimal) -> dict[str, object]:
    return {
        "method": method.value,
        "count": count,
        "total_amount": f"{amount:.2f}",
    }


class DigitalPaymentSummaryQueries:
    """Aggregate each valid Payment once, independently of evidence row cardinality."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def summarize(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        business_timezone: str,
        period_start: datetime,
        period_end: datetime,
    ) -> dict[str, Any]:
        start = period_start.astimezone(UTC)
        end = period_end.astimezone(UTC)
        if end <= start:
            raise InvalidDigitalSummaryPeriodError("period_end must be after period_start.")
        if end - start > _MAX_PERIOD:
            raise InvalidDigitalSummaryPeriodError(
                "Digital summary periods cannot exceed 366 days."
            )

        conditions = (
            PaymentRecord.business_id == business_id,
            PaymentRecord.currency == business_currency,
            PaymentRecord.method.in_([method.value for method in _DIGITAL_METHODS]),
            PaymentRecord.verification_status == "RECORDED",
            PaymentRecord.duplicate_status != DuplicateStatus.CONFIRMED_DUPLICATE.value,
            PaymentRecord.occurred_at >= start,
            PaymentRecord.occurred_at < end,
        )
        method_rows = (
            await self._session.execute(
                select(
                    PaymentRecord.method,
                    func.count(PaymentRecord.id),
                    func.coalesce(func.sum(PaymentRecord.amount), _ZERO),
                )
                .where(*conditions)
                .group_by(PaymentRecord.method)
            )
        ).all()
        method_values = {
            PaymentMethod(method): (int(count), amount)
            for method, count, amount in method_rows
        }
        by_method = [
            _method_summary(method, *method_values.get(method, (0, _ZERO)))
            for method in _DIGITAL_METHODS
        ]

        business_day = func.date(func.timezone(business_timezone, PaymentRecord.occurred_at))
        day_rows = (
            await self._session.execute(
                select(
                    business_day.label("day"),
                    PaymentRecord.method,
                    func.count(PaymentRecord.id),
                    func.coalesce(func.sum(PaymentRecord.amount), _ZERO),
                )
                .where(*conditions)
                .group_by(business_day, PaymentRecord.method)
                .order_by(business_day)
            )
        ).all()
        daily: defaultdict[date, dict[PaymentMethod, tuple[int, Decimal]]] = defaultdict(dict)
        for day, method, count, amount in day_rows:
            daily[day][PaymentMethod(method)] = (int(count), amount)
        by_day: list[dict[str, object]] = []
        for day, methods in daily.items():
            day_count = sum(value[0] for value in methods.values())
            day_total = sum((value[1] for value in methods.values()), start=_ZERO)
            by_day.append(
                {
                    "day": day.isoformat(),
                    "count": day_count,
                    "total_amount": f"{day_total:.2f}",
                    "by_method": [
                        _method_summary(method, *methods.get(method, (0, _ZERO)))
                        for method in _DIGITAL_METHODS
                    ],
                }
            )

        evidence = PaymentQueries.evidence_summary_subquery(business_id)
        exception_row = (
            await self._session.execute(
                select(
                    func.coalesce(func.sum(case((evidence.c.count.is_(None), 1), else_=0)), 0),
                    func.coalesce(func.sum(evidence.c.has_processing), 0),
                    func.coalesce(func.sum(evidence.c.has_failed), 0),
                    func.coalesce(
                        func.sum(
                            case(
                                (
                                    PaymentRecord.duplicate_status
                                    == DuplicateStatus.POSSIBLE_DUPLICATE.value,
                                    1,
                                ),
                                else_=0,
                            )
                        ),
                        0,
                    ),
                )
                .select_from(PaymentRecord)
                .outerjoin(evidence, evidence.c.payment_id == PaymentRecord.id)
                .where(*conditions)
            )
        ).one()

        total_count = sum(value[0] for value in method_values.values())
        total_amount = sum((value[1] for value in method_values.values()), start=_ZERO)
        return {
            "period_start": start.isoformat().replace("+00:00", "Z"),
            "period_end": end.isoformat().replace("+00:00", "Z"),
            "currency": business_currency,
            "count": total_count,
            "total_amount": f"{total_amount:.2f}",
            "by_method": by_method,
            "by_day": by_day,
            "exceptions": {
                "pending_evidence": int(exception_row[0]),
                "processing_evidence": int(exception_row[1]),
                "needs_review": int(exception_row[2]),
                "possible_duplicates": int(exception_row[3]),
            },
        }
