"""Register domain enumerations."""

from enum import StrEnum


class RegisterStatus(StrEnum):
    """Operational status of a cash register."""

    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
