"""Supabase Auth JWT verification through the project's public JWKS."""

import asyncio
from typing import Any, Protocol, cast
from uuid import UUID

import jwt
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientError, PyJWTError

from recon_api.modules.identity_access.application.ports import IdentityCredentialSource
from recon_api.modules.identity_access.domain.entities import CurrentUser, normalize_email
from recon_api.modules.identity_access.domain.errors import AuthenticationRequiredError

_ALLOWED_ASYMMETRIC_ALGORITHMS = ("ES256", "RS256")
_REQUIRED_CLAIMS = ("aud", "exp", "iss", "sub")


class SigningKey(Protocol):
    """Minimum signing-key shape consumed by PyJWT."""

    @property
    def key(self) -> Any:
        """Return a cryptography-compatible public key."""
        ...


class SigningKeyProvider(Protocol):
    """Resolve one public signing key from a token's untrusted header."""

    def get_signing_key_from_jwt(self, token: str) -> SigningKey:
        """Return the trusted JWKS key matching the token key identifier."""
        ...


class SupabaseIdentityProvider:
    """Verify Supabase access tokens without putting Auth in the request hot path."""

    credential_source = IdentityCredentialSource.AUTHORIZATION_HEADER

    def __init__(
        self,
        *,
        issuer: str,
        audience: str = "authenticated",
        jwks_cache_seconds: int = 300,
        jwks_timeout_seconds: float = 5.0,
        signing_keys: SigningKeyProvider | None = None,
    ) -> None:
        self._issuer = issuer.rstrip("/")
        self._audience = audience
        self._signing_keys = signing_keys or cast(
            SigningKeyProvider,
            PyJWKClient(
                f"{self._issuer}/.well-known/jwks.json",
                cache_keys=False,
                cache_jwk_set=True,
                lifespan=jwks_cache_seconds,
                timeout=jwks_timeout_seconds,
            ),
        )

    async def authenticate(self, credential: str | None) -> CurrentUser:
        """Verify a Bearer token and map its subject UUID to the product identity."""
        if credential is None or not credential.strip():
            raise AuthenticationRequiredError()

        try:
            return await asyncio.to_thread(self._verify, credential)
        except AuthenticationRequiredError:
            raise
        except (PyJWKClientError, PyJWTError, TypeError, ValueError) as exc:
            raise AuthenticationRequiredError(
                message="The Supabase access token could not be verified."
            ) from exc

    def _verify(self, credential: str) -> CurrentUser:
        signing_key = self._signing_keys.get_signing_key_from_jwt(credential)
        claims = cast(
            dict[str, object],
            jwt.decode(
                credential,
                signing_key.key,
                algorithms=list(_ALLOWED_ASYMMETRIC_ALGORITHMS),
                audience=self._audience,
                issuer=self._issuer,
                options={"require": list(_REQUIRED_CLAIMS)},
            ),
        )
        subject = claims.get("sub")
        if not isinstance(subject, str):
            raise AuthenticationRequiredError(
                message="The Supabase access token subject is not a UUID."
            )
        try:
            user_id = UUID(subject)
        except ValueError as exc:
            raise AuthenticationRequiredError(
                message="The Supabase access token subject is not a UUID."
            ) from exc
        email_claim = claims.get("email")
        email = normalize_email(email_claim) if isinstance(email_claim, str) else None
        return CurrentUser(id=user_id, email=email or None)
