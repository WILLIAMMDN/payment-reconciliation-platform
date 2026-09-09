"""Cash close reconciliation status vocabulary."""

from enum import StrEnum


class CashCloseStatus(StrEnum):
    """The only reconciliation outcomes persisted by VS01."""

    BALANCED = "BALANCED"
    DIFFERENCE = "DIFFERENCE"
