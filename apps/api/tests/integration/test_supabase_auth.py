"""PostgreSQL integration coverage for Supabase identity anchoring."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ec import (
    SECP256R1,
    EllipticCurvePublicKey,
    generate_private_key,
)
from httpx import ASGITransport, AsyncClient
from pydantic import HttpUrl
from sqlalchemy import func, select

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.identity_access.infrastructure.supabase_identity import (
    SupabaseIdentityProvider,
)

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

_PROJECT_URL = "https://test-project.supabase.co"
_ISSUER = f"{_PROJECT_URL}/auth/v1"


@dataclass(frozen=True)
class _SigningKey:
    key: EllipticCurvePublicKey


class _StaticSigningKeys:
    def __init__(self, key: EllipticCurvePublicKey) -> None:
        self._key = _SigningKey(key)

    def get_signing_key_from_jwt(self, token: str) -> _SigningKey:
        return self._key


async def test_valid_supabase_identity_anchors_user_before_business_bootstrap(
    database: Database,
) -> None:
    private_key = generate_private_key(SECP256R1())
    user_id = uuid4()
    suffix = uuid4().hex[:8]
    raw_email = f" Authenticated.User.{suffix}@Example.COM "
    expected_email = f"authenticated.user.{suffix}@example.com"
    now = datetime.now(UTC)
    token = jwt.encode(
        {
            "aud": "authenticated",
            "exp": now + timedelta(minutes=5),
            "iat": now,
            "iss": _ISSUER,
            "sub": str(user_id),
            "email": raw_email,
        },
        private_key,
        algorithm="ES256",
        headers={"kid": "fixture-key"},
    )
    app = create_app(
        Settings(
            environment=Environment.STAGING,
            supabase_project_url=HttpUrl(_PROJECT_URL),
        )
    )
    app.state.identity_provider = SupabaseIdentityProvider(
        issuer=_ISSUER,
        signing_keys=_StaticSigningKeys(private_key.public_key()),
    )

    async def use_database() -> Database:
        return database

    app.dependency_overrides[get_database] = use_database

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        headers = {
            "Authorization": f"Bearer {token}",
            "Idempotency-Key": f"supabase-bootstrap-{uuid4()}",
        }
        payload = {
            "name": f"Supabase bootstrap {uuid4().hex[:8]}",
            "operating_mode": "SOLO",
            "currency": "PEN",
            "timezone": "UTC",
        }
        first = await client.post(
            "/api/v1/businesses",
            headers=headers,
            json=payload,
        )
        replay = await client.post(
            "/api/v1/businesses",
            headers=headers,
            json=payload,
        )

    await app.state.database.dispose()

    assert first.status_code == 201, first.text
    assert replay.status_code == 201, replay.text
    assert replay.json() == first.json()
    async with database.transaction() as session:
        anchor_count = await session.scalar(
            select(func.count()).select_from(UserRecord).where(UserRecord.id == user_id)
        )
        membership = await session.scalar(
            select(MembershipRecord).where(MembershipRecord.user_id == user_id)
        )
        user = await session.get(UserRecord, user_id)
    assert anchor_count == 1
    assert membership is not None
    assert membership.role is BusinessRole.OWNER
    assert user is not None
    assert user.email == expected_email
