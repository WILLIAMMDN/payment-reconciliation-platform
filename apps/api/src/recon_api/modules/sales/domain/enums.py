"""Sale lifecycle vocabulary frozen for FIN-001."""

from enum import StrEnum


class SaleStatus(StrEnum):
    """The sole Sale state produced by FIN-001."""

    RECORDED = "RECORDED"
