"""Framework-independent shift entities."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.shifts.domain.enums import ShiftStatus


@dataclass(frozen=True, slots=True)
class Shift:
    """Operational cash register shift session."""

    id: UUID
    business_id: UUID
    register_id: UUID
    opened_by_user_id: UUID
    closed_by_user_id: UUID | None
    opened_at: datetime
    closed_at: datetime | None
    opening_cash: Decimal
    currency: str
    status: ShiftStatus
    created_at: datetime
    updated_at: datetime
