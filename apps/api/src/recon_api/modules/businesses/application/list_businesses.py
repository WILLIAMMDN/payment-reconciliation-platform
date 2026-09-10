"""List business memberships for authenticated identity bootstrap."""

from collections.abc import Sequence

from recon_api.modules.businesses.application.ports import BusinessContextRepository
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.identity_access.domain.entities import CurrentUser


class ListUserBusinesses:
    """Return only businesses joined through the current user's memberships."""

    def __init__(self, repository: BusinessContextRepository) -> None:
        self._repository = repository

    async def execute(self, *, current_user: CurrentUser) -> Sequence[BusinessContext]:
        return await self._repository.list_for_user(user_id=current_user.id)
