"""Application ports for register persistence."""

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from recon_api.modules.registers.domain.entities import Register


class RegisterRepository(Protocol):
    """Persistence contract for register aggregates."""

    async def create(self, register: Register) -> Register:
        """Persist a new register."""
        ...

    async def get_by_id(self, business_id: UUID, register_id: UUID) -> Register | None:
        """Find a register within a business context."""
        ...

    async def get_by_code(self, business_id: UUID, code: str) -> Register | None:
        """Find a register by unique code within a business context."""
        ...

    async def list_by_business_id(
        self,
        business_id: UUID,
        branch_id: UUID | None = None,
    ) -> Sequence[Register]:
        """List all registers belonging to a business, optionally filtered by branch."""
        ...

    async def branch_exists_in_business(self, business_id: UUID, branch_id: UUID) -> bool:
        """Check if a branch exists and belongs to the given business."""
        ...
