"""FastAPI identity dependencies isolated from product routers."""

from typing import Annotated, cast

from fastapi import Depends, Header, Request, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.identity_access.application.authenticate_user import AuthenticateUser
from recon_api.modules.identity_access.application.ports import (
    IdentityCredentialSource,
    IdentityProvider,
    UserAnchorRepository,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser, normalize_email
from recon_api.modules.identity_access.infrastructure.repositories import (
    SqlAlchemyUserAnchorRepository,
)

_bearer_scheme = HTTPBearer(
    auto_error=False,
    bearerFormat="JWT",
    description="Supabase Auth access token used in staging and production.",
)


def get_identity_provider(request: Request) -> IdentityProvider:
    """Resolve the application-composed identity provider."""
    return cast(IdentityProvider, request.app.state.identity_provider)


def get_user_anchor_repository(
    database: Annotated[Database, Depends(get_database)],
) -> UserAnchorRepository:
    """Bind authenticated identities to the local users table."""
    return SqlAlchemyUserAnchorRepository(database)


async def get_current_user(
    identity_provider: Annotated[IdentityProvider, Depends(get_identity_provider)],
    user_anchors: Annotated[UserAnchorRepository, Depends(get_user_anchor_repository)],
    bearer: Annotated[HTTPAuthorizationCredentials | None, Security(_bearer_scheme)],
    development_user_id: Annotated[
        str | None,
        Header(alias="X-Development-User-Id", include_in_schema=False),
    ] = None,
    development_user_email: Annotated[
        str | None,
        Header(alias="X-Development-User-Email", include_in_schema=False),
    ] = None,
) -> CurrentUser:
    """Authenticate the request through the replaceable identity boundary."""
    if identity_provider.credential_source is IdentityCredentialSource.AUTHORIZATION_HEADER:
        credential = bearer.credentials if bearer is not None else None
        return await AuthenticateUser(identity_provider, user_anchors).execute(
            credential=credential
        )
    current_user = await identity_provider.authenticate(development_user_id)
    if development_user_email is None:
        return current_user
    normalized_email = normalize_email(development_user_email)
    return CurrentUser(id=current_user.id, email=normalized_email or None)
