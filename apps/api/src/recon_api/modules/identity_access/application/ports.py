"""Application ports for resolving request identities."""

from typing import Protocol

from recon_api.modules.identity_access.domain.entities import CurrentUser


class IdentityProvider(Protocol):
    """Replaceable authentication boundary for development and future OIDC."""

    async def authenticate(self, credential: str | None) -> CurrentUser:
        """Validate a credential and return the authenticated user."""
        ...
