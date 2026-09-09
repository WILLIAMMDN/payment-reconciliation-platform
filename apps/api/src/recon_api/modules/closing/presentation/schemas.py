"""Strict HTTP schemas for cash position and close endpoints."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney, ExactSignedMoney
from recon_api.modules.closing.domain.entities import CashClose, CashPosition
from recon_api.modules.closing.domain.enums import CashCloseStatus


class CashMovementReversalBreakdown(BaseModel):
    """Gross reversed amount by original movement type."""

    model_config = ConfigDict(frozen=True)

    cash_in: ExactNonNegativeMoney
    payout: ExactNonNegativeMoney
    cash_drop: ExactNonNegativeMoney


class CashPositionRead(BaseModel):
    """Derived, recalculable position for an open Shift."""

    model_config = ConfigDict(frozen=True)

    shift_id: UUID
    currency: CurrencyCode
    opening_cash: ExactNonNegativeMoney
    cash_payments: ExactNonNegativeMoney
    cash_in: ExactNonNegativeMoney
    payout: ExactNonNegativeMoney
    cash_drop: ExactNonNegativeMoney
    reversals: CashMovementReversalBreakdown
    expected_cash: ExactNonNegativeMoney
    calculated_at: datetime

    @classmethod
    def from_domain(cls, position: CashPosition) -> "CashPositionRead":
        return cls(
            shift_id=position.shift_id,
            currency=position.currency,
            opening_cash=position.opening_cash,
            cash_payments=position.cash_payments,
            cash_in=position.cash_in,
            payout=position.payout,
            cash_drop=position.cash_drop,
            reversals=CashMovementReversalBreakdown(
                cash_in=position.reversals.cash_in,
                payout=position.reversals.payout,
                cash_drop=position.reversals.cash_drop,
            ),
            expected_cash=position.expected_cash,
            calculated_at=position.calculated_at,
        )


class CashCloseRequest(BaseModel):
    """One physical cash count declared by the closing actor."""

    model_config = ConfigDict(extra="forbid")

    observed_cash: ExactNonNegativeMoney
    currency: CurrencyCode


class CashCloseRead(BaseModel):
    """Official immutable CashClose snapshot."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    currency: CurrencyCode
    opening_cash: ExactNonNegativeMoney
    cash_payments: ExactNonNegativeMoney
    net_cash_in: ExactNonNegativeMoney
    net_payouts: ExactNonNegativeMoney
    net_cash_drops: ExactNonNegativeMoney
    cash_refunds: ExactNonNegativeMoney
    expected_cash: ExactNonNegativeMoney
    observed_cash: ExactNonNegativeMoney
    difference_amount: ExactSignedMoney
    status: CashCloseStatus
    closed_by_user_id: UUID
    closed_at: datetime

    @classmethod
    def from_domain(cls, close: CashClose) -> "CashCloseRead":
        return cls(
            id=close.id,
            business_id=close.business_id,
            shift_id=close.shift_id,
            currency=close.currency,
            opening_cash=close.opening_cash,
            cash_payments=close.cash_payments,
            net_cash_in=close.net_cash_in,
            net_payouts=close.net_payouts,
            net_cash_drops=close.net_cash_drops,
            cash_refunds=close.cash_refunds,
            expected_cash=close.expected_cash,
            observed_cash=close.observed_cash,
            difference_amount=close.difference_amount,
            status=close.status,
            closed_by_user_id=close.closed_by_user_id,
            closed_at=close.closed_at,
        )
