"""Application ports for shift persistence."""

from typing import Protocol
from uuid import UUID

from recon_api.modules.shifts.domain.entities import Shift


class ShiftRepository(Protocol):
    """Persistence contract for shift aggregates."""

    async def create(self, shift: Shift) -> Shift:
        """Persist a new shift. Must ensure atomicity of the active-shift invariant."""
        ...

    async def get_by_id(self, business_id: UUID, shift_id: UUID) -> Shift | None:
        """Find a shift within a business context."""
        ...

    async def get_active_by_register_id(self, business_id: UUID, register_id: UUID) -> Shift | None:
        """Find the currently open shift for a register in a business context."""
        ...

    async def register_exists_in_business(self, business_id: UUID, register_id: UUID) -> bool:
        """Check if a register exists and belongs to the given business."""
        ...
