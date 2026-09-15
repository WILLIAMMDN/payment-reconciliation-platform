"""Framework-independent audit event values."""

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID


@dataclass(frozen=True, slots=True)
class AuditEvent:
    """One append-only accountability event committed with its mutation."""

    business_id: UUID
    actor_user_id: UUID
    entity_type: str
    entity_id: UUID
    action: str
    occurred_at: datetime
    request_id: str
    before: dict[str, Any] | None
    after: dict[str, Any]
