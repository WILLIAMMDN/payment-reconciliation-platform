"""Persistence ports required for business context queries."""

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from recon_api.modules.businesses.domain.entities import Business, BusinessContext


class BusinessContextRepository(Protocol):
    """Tenant-safe lookup surface for protected operations."""

    async def find_for_membership(
        self, *, user_id: UUID, business_id: UUID
    ) -> BusinessContext | None:
        """Return context only when the exact user/business membership exists."""
        ...

    async def list_for_user(self, *, user_id: UUID) -> Sequence[BusinessContext]:
        """Return only businesses for which the user has a membership."""
        ...


class BusinessAdministrationRepository(Protocol):
    """Locked persistence surface for administrative Business changes."""

    async def get_for_update(self, *, business_id: UUID) -> Business | None:
        """Load and lock the Business root."""
        ...

    async def update(self, business: Business) -> Business:
        """Persist safe mutable administrative fields."""
        ...
