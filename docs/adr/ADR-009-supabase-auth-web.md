# ADR-008 â€” Supabase Auth for the Angular web app (identity/session only)
Status: Accepted (AUTH-002).

Decision: add `@supabase/supabase-js` (MIT, actively maintained) to `apps/web` as the
sole client for identity/session in staging and production. Confined to a dedicated
`core/auth/` boundary; no other file imports the package directly.

Why: Angular has no built-in auth client, and hand-rolling token storage/refresh is
exactly the class of bug Supabase Auth already solves (session persistence, refresh,
cross-tab sign-out). It replaces nothing proprietary â€” normalization, matching,
anti-fraud and reconciliation logic are untouched (ADR-007).

Boundaries (frozen, see `.agent/tasks/AUTH-002-SUPABASE-WEB.md`):
- Supabase Auth is identity/session only. FastAPI remains authoritative for
  tenant/RBAC decisions (`docs/security/PERMISSIONS.md`); the browser never derives
  role/permission from the Supabase session.
- Only the Supabase URL and publishable (anon) key ever reach the browser â€” never a
  service-role key.
- Development is unaffected: `environment.ts` ships `supabaseUrl`/`supabasePublishableKey`
  empty, so the auth boundary reports permanently unauthenticated and the existing
  deterministic `X-Development-User-Id` header flow keeps working exactly as before.
- Staging/production get real values via `environment.staging.ts` /
  `environment.production.ts`, swapped at build time through Angular
  `fileReplacements` (see `angular.json`). Those files ship with empty placeholders â€”
  the deployment pipeline must populate them from the real project's credentials.
  Nobody should invent or commit real project values there.

Consequence: the Supabase client participates in bootstrap because the auth guard/interceptor run before first navigation. The 1.5MB initial-bundle warning budget remains intentionally unchanged so authentication cost stays visible as a performance signal; the 2.5MB error ceiling is unchanged. Bundle optimization/lazy-loading must be handled explicitly rather than by silently widening the warning threshold.
