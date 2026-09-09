"""Frozen physical cash movement taxonomy."""

from enum import StrEnum


class CashMovementType(StrEnum):
    """Explainable drawer effects permitted by FIN-001."""

    CASH_IN = "CASH_IN"
    PAYOUT = "PAYOUT"
    CASH_DROP = "CASH_DROP"
    REVERSAL = "REVERSAL"
