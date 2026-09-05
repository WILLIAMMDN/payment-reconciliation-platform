"""Framework-independent register entities."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.registers.domain.enums import RegisterStatus


@dataclass(frozen=True, slots=True)
class Register:
    """Logical cash register / POS station belonging to a business and branch."""

    id: UUID
    business_id: UUID
    branch_id: UUID
    name: str
    code: str
    status: RegisterStatus
    created_at: datetime
    updated_at: datetime
