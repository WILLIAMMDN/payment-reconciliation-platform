# ADR-008 — Supabase Auth with Local JWT Verification

Status: Accepted.

## Context

Deployed environments need a production identity provider while the product already owns
multi-tenant users, memberships, RBAC, and financial authorization. Calling a remote identity
endpoint for every API request would add availability and latency coupling. Verifying a shared
JWT secret inside the API would expand secret exposure and allow token minting if compromised.

## Decision

Use Supabase Auth for authentication only. The API validates Supabase access tokens locally
against the project's public JWKS and maps the verified UUID `sub` to `CurrentUser.id`.

- Accept only the Supabase-supported asymmetric algorithms `ES256` and `RS256`.
- Require and verify signature, exact issuer, `authenticated` audience, expiry, and UUID subject.
- Cache the JWKS for 300 seconds by default and never allow configuration above 600 seconds,
  matching Supabase's published edge-cache rotation window.
- Preserve the development UUID identity adapter only for `development` and `test`.
- Idempotently provision the local `users` anchor after successful authentication; never derive
  membership, RBAC, tenant, or financial authority from token metadata.
- Do not store or log access tokens, refresh tokens, passwords, Supabase JWT secrets, or
  service-role keys.

Use `PyJWT[crypto]` 2.14.0 for JOSE/JWT and asymmetric key verification. It is MIT licensed,
supports Python 3.12+, publishes typed APIs, and is actively maintained. A dedicated library is
required because implementing JWT parsing and cryptography in application code is unsafe and
the Python/FastAPI standard library does not provide JOSE verification.

## Consequences

- Normal requests verify locally after bounded JWKS discovery, so Supabase Auth is not in the
  hot path on every request.
- A first request for an uncached or rotated key may require network access to the public JWKS.
- Key revocation may take up to the combined upstream/application cache window; operators must
  allow rotation propagation before revoking a prior key.
- Existing local membership and permission behavior is unchanged.
- A real Supabase project must use an asymmetric signing key. Legacy `HS256` tokens are rejected
  by design.
