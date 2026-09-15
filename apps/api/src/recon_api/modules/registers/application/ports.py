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

    async def update(self, register: Register) -> Register:
        """Persist mutable fields on an existing register."""
        ...

    async def get_for_update(self, business_id: UUID, register_id: UUID) -> Register | None:
        """Find and lock a register inside one business."""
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

    async def branch_is_active(self, business_id: UUID, branch_id: UUID) -> bool:
        """Return whether the target branch exists and is operationally active."""
        ...

    async def has_open_shift(self, business_id: UUID, register_id: UUID) -> bool:
        """Return whether a register currently owns an open Shift."""
        ...
