"""Application ports for resolving identities and their local anchor."""

from enum import StrEnum
from typing import Protocol
from uuid import UUID

from recon_api.modules.identity_access.domain.entities import CurrentUser


class IdentityCredentialSource(StrEnum):
    """Credential transport selected by the composed identity provider."""

    DEVELOPMENT_HEADER = "development_header"
    AUTHORIZATION_HEADER = "authorization_header"


class IdentityProvider(Protocol):
    """Replaceable authentication boundary for local and deployed environments."""

    credential_source: IdentityCredentialSource

    async def authenticate(self, credential: str | None) -> CurrentUser:
        """Validate a credential and return the authenticated user."""
        ...


class UserAnchorRepository(Protocol):
    """Persistence boundary for the minimal local user record."""

    async def ensure_exists(self, *, user_id: UUID, email: str | None = None) -> None:
        """Idempotently create the local user anchor."""
        ...
