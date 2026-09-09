"""Framework-independent cash position and close values."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.closing.domain.enums import CashCloseStatus


@dataclass(frozen=True, slots=True)
class ReversalBreakdown:
    """Gross reversals grouped by the original movement type."""

    cash_in: Decimal
    payout: Decimal
    cash_drop: Decimal


@dataclass(frozen=True, slots=True)
class CashPosition:
    """Derived cash position; never stored as a mutable accumulator."""

    shift_id: UUID
    currency: str
    opening_cash: Decimal
    cash_payments: Decimal
    cash_in: Decimal
    payout: Decimal
    cash_drop: Decimal
    reversals: ReversalBreakdown
    calculated_at: datetime

    @property
    def net_cash_in(self) -> Decimal:
        return self.cash_in - self.reversals.cash_in

    @property
    def net_payouts(self) -> Decimal:
        return self.payout - self.reversals.payout

    @property
    def net_cash_drops(self) -> Decimal:
        return self.cash_drop - self.reversals.cash_drop

    @property
    def expected_cash(self) -> Decimal:
        return (
            self.opening_cash
            + self.cash_payments
            + self.net_cash_in
            - self.net_payouts
            - self.net_cash_drops
        )


def reconciliation_result(
    *, observed_cash: Decimal, expected_cash: Decimal
) -> tuple[Decimal, CashCloseStatus]:
    """Return the canonical signed difference and persisted VS01 status."""
    difference = observed_cash - expected_cash
    status = (
        CashCloseStatus.BALANCED if difference == Decimal("0.00") else CashCloseStatus.DIFFERENCE
    )
    return difference, status


@dataclass(frozen=True, slots=True)
class CashClose:
    """Immutable accounting-operational snapshot for one closed Shift."""

    id: UUID
    business_id: UUID
    shift_id: UUID
    currency: str
    opening_cash: Decimal
    cash_payments: Decimal
    net_cash_in: Decimal
    net_payouts: Decimal
    net_cash_drops: Decimal
    cash_refunds: Decimal
    expected_cash: Decimal
    observed_cash: Decimal
    difference_amount: Decimal
    status: CashCloseStatus
    closed_by_user_id: UUID
    closed_at: datetime
    created_at: datetime
