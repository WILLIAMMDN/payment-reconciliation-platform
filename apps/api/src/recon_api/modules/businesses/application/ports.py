"""Persistence ports required to resolve a business context."""

from typing import Protocol
from uuid import UUID

from recon_api.modules.businesses.domain.entities import BusinessContext


class BusinessContextRepository(Protocol):
    """Tenant-safe lookup surface for protected operations."""

    async def find_for_membership(
        self, *, user_id: UUID, business_id: UUID
    ) -> BusinessContext | None:
        """Return context only when the exact user/business membership exists."""
        ...
