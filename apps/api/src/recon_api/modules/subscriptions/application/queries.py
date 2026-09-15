"""Read-only subscription application queries."""

from collections.abc import Sequence
from uuid import UUID

from recon_api.modules.subscriptions.application.ports import SubscriptionRepository
from recon_api.modules.subscriptions.domain.entities import BusinessSubscription, Plan


class GetCurrentBusinessSubscription:
    """Load the SaaS subscription for the validated Business context."""

    def __init__(self, repository: SubscriptionRepository) -> None:
        self._repository = repository

    async def execute(self, *, business_id: UUID) -> BusinessSubscription | None:
        return await self._repository.get_current(business_id)


class ListVisiblePlans:
    """List only catalog entries available for display."""

    def __init__(self, repository: SubscriptionRepository) -> None:
        self._repository = repository

    async def execute(self) -> Sequence[Plan]:
        return await self._repository.list_visible_plans()
