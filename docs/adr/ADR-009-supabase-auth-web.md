# ADR-009 — Supabase Auth for the Angular web app (identity/session only)

Status: Accepted (AUTH-002).

## Decision

Use `@supabase/supabase-js` as the sole browser client for identity and session handling in staging and production. Keep it confined to `core/auth/`; product features do not import Supabase directly.

Angular has no built-in auth client, and hand-rolling token storage, refresh, password recovery, and cross-tab sign-out would recreate security-sensitive behavior already provided by Supabase Auth. This decision does not move normalization, matching, anti-fraud, reconciliation, tenant, or RBAC logic out of FastAPI.

## Boundaries

- Supabase Auth is identity/session only. FastAPI remains authoritative for tenant/RBAC and financial authorization (`docs/security/PERMISSIONS.md`).
- Only the Supabase URL and browser-safe publishable key reach the browser; never a secret/service-role key.
- Development can keep the deterministic `X-Development-User-Id` path when Supabase is unconfigured.
- Staging/production receive real values through deployment-time environment configuration; no live credentials are committed.
- Password recovery uses `resetPasswordForEmail()` with a redirect back to `/login?recovery=1`, then `updateUser({ password })` after Supabase establishes the recovery session.
- Recovery UI must always return a generic success message so the browser does not reveal whether an email address belongs to an account.
- The recovery redirect URL must be present in the Supabase Auth redirect allow-list for each deployed environment.

## Consequences

The Supabase client participates in application bootstrap because the auth guard and interceptor run before first protected navigation. The 1.5 MB initial-bundle warning budget remains intentionally unchanged so authentication cost stays visible as a performance signal; the 2.5 MB error ceiling is unchanged. Bundle optimization or lazy-loading must be handled explicitly instead of silently widening the warning threshold.
