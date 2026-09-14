"""Authenticate an external identity and establish its local persistence anchor."""

from recon_api.modules.identity_access.application.ports import (
    IdentityProvider,
    UserAnchorRepository,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser


class AuthenticateUser:
    """Coordinate authentication without granting product authorization."""

    def __init__(
        self,
        identity_provider: IdentityProvider,
        user_anchors: UserAnchorRepository,
    ) -> None:
        self._identity_provider = identity_provider
        self._user_anchors = user_anchors

    async def execute(self, *, credential: str | None) -> CurrentUser:
        """Return a verified user after idempotently provisioning its local anchor."""
        current_user = await self._identity_provider.authenticate(credential)
        await self._user_anchors.ensure_exists(
            user_id=current_user.id,
            email=current_user.email,
        )
        return current_user
