# Supabase Authentication API Contract

Status: Accepted by **AUTH-001**.

## Deployed requests

All product routes require a Supabase Auth access token:

```http
Authorization: Bearer <access-token>
```

`/health`, `/ready`, and API documentation remain public. The OpenAPI document declares the
`HTTPBearer` security scheme on product operations.

The API accepts a token only when all of these checks pass:

- the signature matches a public key from
  `<SUPABASE_PROJECT_URL>/auth/v1/.well-known/jwks.json`;
- the asymmetric algorithm is `ES256` or `RS256`;
- `iss` exactly equals `<SUPABASE_PROJECT_URL>/auth/v1`;
- `aud` contains the `authenticated` audience;
- `exp` is present and has not elapsed; and
- `sub` is present and is a UUID.

The verified `sub` becomes `CurrentUser.id`. When present, the verified `email` claim is
normalized and becomes `CurrentUser.email`. The API then upserts the minimal local `users`
anchor and its normalized email. This provisioning is retry-safe and does not grant a
membership, business role, permission, or financial authority. Invitation acceptance requires
this authenticated email and an exact normalized match with the invitation recipient.

## Failure contract

Missing, malformed, expired, wrong-issuer, wrong-audience, unsupported-algorithm,
unknown-key, and bad-signature tokens all return the same non-sensitive response shape:

```json
{
  "type": "about:blank",
  "title": "Unauthorized",
  "status": 401,
  "detail": "Authentication is required.",
  "instance": "/api/v1/example",
  "request_id": "request-correlation-id",
  "application_code": "authentication_required"
}
```

The response never reveals token contents or the failing cryptographic/claim check.

## Development and test

`development` and `test` continue to use `X-Development-User-Id: <uuid>`. Invitation acceptance
also uses `X-Development-User-Email` in those environments to emulate the provider-owned email
claim. Both headers are hidden from OpenAPI and rejected by composition in `staging` and
`production`; those environments require `SUPABASE_PROJECT_URL` and Bearer authentication.

## Configuration

| Variable | Requirement | Purpose |
| --- | --- | --- |
| `SUPABASE_PROJECT_URL` | Required in staging/production | Public HTTPS project origin; not a secret. |
| `SUPABASE_JWKS_CACHE_SECONDS` | Optional, default 300, max 600 | Bounds local JWKS caching for signing-key rotation. |
| `SUPABASE_JWKS_TIMEOUT_SECONDS` | Optional, default 5, max 30 | Bounds JWKS network lookup latency. |

No Supabase secret key, legacy JWT secret, password, refresh token, or access token belongs in
server configuration or persistent storage for this integration.
