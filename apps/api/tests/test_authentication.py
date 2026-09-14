"""HTTP authentication contract tests with local asymmetric JWT fixtures."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ec import (
    SECP256R1,
    EllipticCurvePrivateKey,
    EllipticCurvePublicKey,
    generate_private_key,
)
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient

from recon_api.core.errors.schemas import ProblemDetail
from recon_api.modules.identity_access.application.ports import UserAnchorRepository
from recon_api.modules.identity_access.domain.entities import CurrentUser
from recon_api.modules.identity_access.infrastructure.supabase_identity import (
    SupabaseIdentityProvider,
)
from recon_api.modules.identity_access.presentation.dependencies import (
    get_current_user,
    get_identity_provider,
    get_user_anchor_repository,
)

_ISSUER = "https://test-project.supabase.co/auth/v1"


@dataclass(frozen=True)
class _SigningKey:
    key: EllipticCurvePublicKey


class _StaticSigningKeys:
    def __init__(self, key: EllipticCurvePublicKey) -> None:
        self._key = _SigningKey(key)

    def get_signing_key_from_jwt(self, token: str) -> _SigningKey:
        return self._key


@dataclass
class _RecordingUserAnchors:
    user_ids: set[UUID] = field(default_factory=set)

    async def ensure_exists(self, *, user_id: UUID, email: str | None = None) -> None:
        self.user_ids.add(user_id)


def _token(private_key: EllipticCurvePrivateKey, user_id: UUID) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "aud": "authenticated",
            "exp": now + timedelta(minutes=5),
            "iat": now,
            "iss": _ISSUER,
            "sub": str(user_id),
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "fixture-key"},
    )


def _configure_supabase_auth(app: FastAPI) -> tuple[EllipticCurvePrivateKey, _RecordingUserAnchors]:
    private_key = generate_private_key(SECP256R1())
    anchors = _RecordingUserAnchors()
    provider = SupabaseIdentityProvider(
        issuer=_ISSUER,
        signing_keys=_StaticSigningKeys(private_key.public_key()),
    )

    async def use_provider() -> SupabaseIdentityProvider:
        return provider

    async def use_anchors() -> UserAnchorRepository:
        return anchors

    app.dependency_overrides[get_identity_provider] = use_provider
    app.dependency_overrides[get_user_anchor_repository] = use_anchors

    @app.get("/test/authenticated-user")
    async def authenticated_user(
        current_user: Annotated[CurrentUser, Depends(get_current_user)],
    ) -> dict[str, str]:
        return {"id": str(current_user.id)}

    return private_key, anchors


@pytest.mark.anyio
async def test_bearer_token_authenticates_and_provisions_user_anchor(app: FastAPI) -> None:
    private_key, anchors = _configure_supabase_auth(app)
    user_id = uuid4()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get(
            "/test/authenticated-user",
            headers={"Authorization": f"Bearer {_token(private_key, user_id)}"},
        )

    assert response.status_code == 200
    assert response.json() == {"id": str(user_id)}
    assert anchors.user_ids == {user_id}


@pytest.mark.anyio
@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Basic not-a-bearer-token"},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer not-a-jwt"},
    ],
)
async def test_invalid_authorization_uses_stable_authentication_error(
    app: FastAPI,
    headers: dict[str, str],
) -> None:
    _configure_supabase_auth(app)
    transport = ASGITransport(app=app, raise_app_exceptions=False)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/test/authenticated-user", headers=headers)

    problem = ProblemDetail.model_validate(response.json())
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert problem.application_code == "authentication_required"
    assert problem.detail == "Authentication is required."
    assert "token" not in response.text.lower()
