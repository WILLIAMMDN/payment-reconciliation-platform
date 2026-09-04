"""FastAPI identity dependencies isolated from product routers."""

from typing import Annotated, cast

from fastapi import Depends, Header, Request

from recon_api.modules.identity_access.application.ports import IdentityProvider
from recon_api.modules.identity_access.domain.entities import CurrentUser


def get_identity_provider(request: Request) -> IdentityProvider:
    """Resolve the application-composed identity provider."""
    return cast(IdentityProvider, request.app.state.identity_provider)


async def get_current_user(
    identity_provider: Annotated[IdentityProvider, Depends(get_identity_provider)],
    development_user_id: Annotated[
        str | None,
        Header(alias="X-Development-User-Id", include_in_schema=False),
    ] = None,
) -> CurrentUser:
    """Authenticate the request through the replaceable identity boundary."""
    return await identity_provider.authenticate(development_user_id)
