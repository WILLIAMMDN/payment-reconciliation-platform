"""Shift domain enumerations."""

from enum import StrEnum


class ShiftStatus(StrEnum):
    """Operational lifecycle status of a shift."""

    OPEN = "OPEN"
    CLOSED = "CLOSED"
