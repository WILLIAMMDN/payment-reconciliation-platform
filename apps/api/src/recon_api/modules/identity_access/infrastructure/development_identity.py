"""Explicit development/test identity adapter pending OIDC integration."""

from uuid import UUID

from recon_api.core.config.settings import Environment
from recon_api.modules.identity_access.application.ports import IdentityCredentialSource
from recon_api.modules.identity_access.domain.entities import CurrentUser
from recon_api.modules.identity_access.domain.errors import AuthenticationRequiredError


class DevelopmentIdentityProvider:
    """Resolve a UUID credential only in non-deployed local/test environments."""

    credential_source = IdentityCredentialSource.DEVELOPMENT_HEADER

    def __init__(self, environment: Environment) -> None:
        self._environment = environment

    async def authenticate(self, credential: str | None) -> CurrentUser:
        """Treat the development identity header as an authenticated local user."""
        if self._environment not in {Environment.DEVELOPMENT, Environment.TEST}:
            raise AuthenticationRequiredError(
                message="The development identity provider is disabled in this environment."
            )
        if credential is None:
            raise AuthenticationRequiredError()
        try:
            user_id = UUID(credential)
        except ValueError as exc:
            raise AuthenticationRequiredError(
                message="The development identity credential is not a UUID."
            ) from exc
        return CurrentUser(id=user_id)
