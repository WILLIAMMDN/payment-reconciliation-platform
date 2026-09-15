"""Persistence ports for subscription queries."""

from abc import ABC, abstractmethod
from collections.abc import Sequence
from uuid import UUID

from recon_api.modules.subscriptions.domain.entities import BusinessSubscription, Plan


class SubscriptionRepository(ABC):
    """Read-only boundary for the current subscription and visible catalog."""

    @abstractmethod
    async def get_current(self, business_id: UUID) -> BusinessSubscription | None:
        """Return only the subscription owned by the requested business."""

    @abstractmethod
    async def list_visible_plans(self) -> Sequence[Plan]:
        """Return active plans explicitly marked visible in the global catalog."""
