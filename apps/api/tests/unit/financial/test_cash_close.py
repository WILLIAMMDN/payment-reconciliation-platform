"""Unit tests for the canonical FIN-002 arithmetic."""

from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from recon_api.modules.closing.domain.entities import (
    CashPosition,
    ReversalBreakdown,
    reconciliation_result,
)
from recon_api.modules.closing.domain.enums import CashCloseStatus


def _position(*, reversals: ReversalBreakdown | None = None) -> CashPosition:
    return CashPosition(
        shift_id=uuid4(),
        currency="PEN",
        opening_cash=Decimal("100.00"),
        cash_payments=Decimal("50.00"),
        cash_in=Decimal("30.00"),
        payout=Decimal("20.00"),
        cash_drop=Decimal("10.00"),
        reversals=reversals
        or ReversalBreakdown(
            cash_in=Decimal("0.00"),
            payout=Decimal("0.00"),
            cash_drop=Decimal("0.00"),
        ),
        calculated_at=datetime.now(UTC),
    )


def test_expected_cash_uses_canonical_formula() -> None:
    assert _position().expected_cash == Decimal("150.00")


def test_reversals_apply_the_opposite_contribution_of_their_targets() -> None:
    position = _position(
        reversals=ReversalBreakdown(
            cash_in=Decimal("30.00"),
            payout=Decimal("20.00"),
            cash_drop=Decimal("10.00"),
        )
    )
    assert position.net_cash_in == Decimal("0.00")
    assert position.net_payouts == Decimal("0.00")
    assert position.net_cash_drops == Decimal("0.00")
    assert position.expected_cash == Decimal("150.00")


def test_difference_sign_and_status() -> None:
    assert reconciliation_result(
        observed_cash=Decimal("130.00"), expected_cash=Decimal("130.00")
    ) == (Decimal("0.00"), CashCloseStatus.BALANCED)
    assert reconciliation_result(
        observed_cash=Decimal("125.00"), expected_cash=Decimal("130.00")
    ) == (Decimal("-5.00"), CashCloseStatus.DIFFERENCE)
    assert reconciliation_result(
        observed_cash=Decimal("135.00"), expected_cash=Decimal("130.00")
    ) == (Decimal("5.00"), CashCloseStatus.DIFFERENCE)
