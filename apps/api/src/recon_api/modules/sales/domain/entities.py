"""Framework-independent immutable Sale fact."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.sales.domain.enums import SaleStatus


@dataclass(frozen=True, slots=True)
class Sale:
    """A commercial obligation recorded by a business."""

    id: UUID
    business_id: UUID
    branch_id: UUID
    register_id: UUID
    shift_id: UUID
    created_by_user_id: UUID
    sale_number: str
    total_amount: Decimal
    currency: str
    status: SaleStatus
    occurred_at: datetime
    created_at: datetime
