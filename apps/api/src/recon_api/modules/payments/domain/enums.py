"""Cash Payment vocabulary frozen for VS01."""

from enum import StrEnum


class PaymentMethod(StrEnum):
    """The sole payment method accepted by FIN-001."""

    CASH = "CASH"


class PaymentVerificationStatus(StrEnum):
    """The sole verification state produced for cash in FIN-001."""

    RECORDED = "RECORDED"
