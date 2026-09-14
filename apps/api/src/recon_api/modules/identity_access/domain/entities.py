"""Identity values exposed to protected application operations."""

from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """Authenticated product user for the current request."""

    id: UUID
    email: str | None = None


def normalize_email(value: str) -> str:
    """Return the canonical email representation used for identity matching."""
    return value.strip().casefold()
