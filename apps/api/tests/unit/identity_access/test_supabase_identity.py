"""Supabase JWT identity adapter tests with local asymmetric keys."""

import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric.ec import (
    SECP256R1,
    EllipticCurvePrivateKey,
    EllipticCurvePublicKey,
    generate_private_key,
)

from recon_api.modules.identity_access.domain.errors import AuthenticationRequiredError
from recon_api.modules.identity_access.infrastructure.supabase_identity import (
    SupabaseIdentityProvider,
)

_ISSUER = "https://test-project.supabase.co/auth/v1"
_AUDIENCE = "authenticated"


@dataclass(frozen=True)
class _SigningKey:
    key: EllipticCurvePublicKey


class _StaticSigningKeys:
    def __init__(self, key: EllipticCurvePublicKey) -> None:
        self._key = _SigningKey(key)

    def get_signing_key_from_jwt(self, token: str) -> _SigningKey:
        assert token
        return self._key


def _provider(key: EllipticCurvePublicKey) -> SupabaseIdentityProvider:
    return SupabaseIdentityProvider(
        issuer=_ISSUER,
        signing_keys=_StaticSigningKeys(key),
    )


def _claims(user_id: UUID) -> dict[str, object]:
    now = datetime.now(UTC)
    return {
        "aud": _AUDIENCE,
        "exp": now + timedelta(minutes=5),
        "iat": now,
        "iss": _ISSUER,
        "sub": str(user_id),
    }


def _token(
    private_key: EllipticCurvePrivateKey,
    claims: dict[str, object],
    *,
    algorithm: str = "ES256",
) -> str:
    return jwt.encode(
        claims,
        private_key,
        algorithm=algorithm,
        headers={"kid": "fixture-key"},
    )


def test_supabase_identity_accepts_valid_asymmetric_access_token() -> None:
    private_key = generate_private_key(SECP256R1())
    user_id = uuid4()

    claims = _claims(user_id)
    claims["email"] = " Person@Example.COM "
    current_user = asyncio.run(
        _provider(private_key.public_key()).authenticate(_token(private_key, claims))
    )

    assert current_user.id == user_id
    assert current_user.email == "person@example.com"


@pytest.mark.parametrize(
    ("claim", "value"),
    [
        ("aud", "anon"),
        ("iss", "https://other-project.supabase.co/auth/v1"),
        ("exp", datetime.now(UTC) - timedelta(seconds=1)),
        ("sub", "not-a-uuid"),
    ],
)
def test_supabase_identity_rejects_invalid_required_claims(
    claim: str,
    value: object,
) -> None:
    private_key = generate_private_key(SECP256R1())
    claims = _claims(uuid4())
    claims[claim] = value

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(_provider(private_key.public_key()).authenticate(_token(private_key, claims)))


@pytest.mark.parametrize("missing_claim", ["aud", "exp", "iss", "sub"])
def test_supabase_identity_requires_security_claims(missing_claim: str) -> None:
    private_key = generate_private_key(SECP256R1())
    claims = _claims(uuid4())
    del claims[missing_claim]

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(_provider(private_key.public_key()).authenticate(_token(private_key, claims)))


def test_supabase_identity_rejects_token_signed_by_another_key() -> None:
    trusted_key = generate_private_key(SECP256R1())
    attacker_key = generate_private_key(SECP256R1())

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(
            _provider(trusted_key.public_key()).authenticate(_token(attacker_key, _claims(uuid4())))
        )


def test_supabase_identity_rejects_symmetric_algorithm_confusion() -> None:
    trusted_key = generate_private_key(SECP256R1())
    token = jwt.encode(
        _claims(uuid4()),
        "attacker-controlled-secret-over-32-bytes",
        algorithm="HS256",
        headers={"kid": "fixture-key"},
    )

    with pytest.raises(AuthenticationRequiredError):
        asyncio.run(_provider(trusted_key.public_key()).authenticate(token))


def test_supabase_identity_rejects_missing_or_malformed_token() -> None:
    trusted_key = generate_private_key(SECP256R1())
    provider = _provider(trusted_key.public_key())

    for token in (None, "", "not-a-jwt"):
        with pytest.raises(AuthenticationRequiredError):
            asyncio.run(provider.authenticate(token))
