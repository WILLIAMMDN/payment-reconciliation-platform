"""Application ports for branch persistence."""

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from recon_api.modules.branches.domain.entities import Branch


class BranchRepository(Protocol):
    """Persistence contract for branch aggregates."""

    async def create(self, branch: Branch) -> Branch:
        """Persist a new branch."""
        ...

    async def get_by_id(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        """Find a branch within a business context."""
        ...

    async def list_by_business_id(self, business_id: UUID) -> Sequence[Branch]:
        """List all branches belonging to a business."""
        ...
