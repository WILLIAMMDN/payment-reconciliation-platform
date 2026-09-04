"""Development identity adapter tests."""

import asyncio
from uuid import uuid4

import pytest

from recon_api.core.config.settings import Environment
from recon_api.modules.identity_access.domain.errors import AuthenticationRequiredError
from recon_api.modules.identity_access.infrastructure.development_identity import (
    DevelopmentIdentityProvider,
)


def test_development_identity_resolves_current_user() -> None:
    user_id = uuid4()
    provider = DevelopmentIdentityProvider(Environment.TEST)

    current_user = asyncio.run(provider.authenticate(str(user_id)))

    assert current_user.id == user_id


@pytest.mark.parametrize("credential", [None, "not-a-uuid"])
def test_development_identity_rejects_missing_or_invalid_credential(
    credential: str | None,
) -> None:
    provider = DevelopmentIdentityProvider(Environment.TEST)

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(provider.authenticate(credential))


def test_development_identity_is_disabled_in_production() -> None:
    provider = DevelopmentIdentityProvider(Environment.PRODUCTION)

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(provider.authenticate(str(uuid4())))
