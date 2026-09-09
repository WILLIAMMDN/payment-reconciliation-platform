"""Framework-independent immutable CashMovement fact."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.cash_movements.domain.enums import CashMovementType


@dataclass(frozen=True, slots=True)
class CashMovement:
    """An independent physical-drawer movement or linked reversal."""

    id: UUID
    business_id: UUID
    shift_id: UUID
    type: CashMovementType
    amount: Decimal
    currency: str
    reason: str
    reverses_cash_movement_id: UUID | None
    created_by_user_id: UUID
    occurred_at: datetime
    created_at: datetime
