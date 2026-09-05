"""Application operation that validates and resolves business ownership context."""

from uuid import UUID

from recon_api.modules.businesses.application.ports import BusinessContextRepository
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.errors import BusinessAccessDeniedError
from recon_api.modules.identity_access.domain.entities import CurrentUser


class ResolveBusinessContext:
    """Authorize a user against exactly one requested business."""

    def __init__(self, repository: BusinessContextRepository) -> None:
        self._repository = repository

    async def execute(
        self, *, current_user: CurrentUser, requested_business_id: UUID
    ) -> BusinessContext:
        context = await self._repository.find_for_membership(
            user_id=current_user.id,
            business_id=requested_business_id,
        )
        if context is None:
            raise BusinessAccessDeniedError
        return context
