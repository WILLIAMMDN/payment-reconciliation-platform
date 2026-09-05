"""Branch domain enumerations."""

from enum import StrEnum


class BranchStatus(StrEnum):
    """Operational status of a branch."""

    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
