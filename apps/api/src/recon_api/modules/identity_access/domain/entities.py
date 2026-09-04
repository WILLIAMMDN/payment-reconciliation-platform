"""Identity values exposed to protected application operations."""

from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True, slots=True)
class CurrentUser:
    """Authenticated product user for the current request."""

    id: UUID
