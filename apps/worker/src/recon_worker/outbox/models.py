"""Transport-facing immutable outbox message."""

import json
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.financial_controls.infrastructure.models import OutboxEventRecord


@dataclass(frozen=True, slots=True)
class OutboxMessage:
    """Generic event envelope sent to Redis without domain-specific branching."""

    event_id: UUID
    business_id: UUID
    event_type: str
    aggregate_type: str
    aggregate_id: UUID
    occurred_at: datetime
    payload: dict[str, object]

    @classmethod
    def from_record(cls, record: OutboxEventRecord) -> "OutboxMessage":
        """Copy transport fields without mutating the persisted payload."""
        return cls(
            event_id=record.id,
            business_id=record.business_id,
            event_type=record.event_type,
            aggregate_type=record.aggregate_type,
            aggregate_id=record.aggregate_id,
            occurred_at=record.occurred_at,
            payload=record.payload,
        )

    def as_redis_fields(self) -> dict[str, str]:
        """Return the deterministic string field map accepted by Redis XADD."""
        return {
            "event_id": str(self.event_id),
            "business_id": str(self.business_id),
            "event_type": self.event_type,
            "aggregate_type": self.aggregate_type,
            "aggregate_id": str(self.aggregate_id),
            "occurred_at": self.occurred_at.isoformat(),
            "payload_json": json.dumps(
                self.payload,
                ensure_ascii=False,
                separators=(",", ":"),
                sort_keys=True,
            ),
        }
