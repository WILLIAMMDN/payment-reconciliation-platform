"""Framework-independent branch entities."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.branches.domain.enums import BranchStatus


@dataclass(frozen=True, slots=True)
class Branch:
    """Operational branch belonging to one business."""

    id: UUID
    business_id: UUID
    name: str
    address_text: str | None
    status: BranchStatus
    created_at: datetime
    updated_at: datetime
