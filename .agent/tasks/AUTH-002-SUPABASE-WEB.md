# AUTH-002 — Supabase Auth Web

## Objective
Add production-ready Supabase Auth session/login integration to Angular without moving business authorization into the browser.

## Canonical references
- `AGENTS.md`
- `docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `docs/engineering/GIT-WORKFLOW.md`
- `docs/engineering/CODE-QUALITY.md`
- `docs/security/PERMISSIONS.md`
- existing `APP_CONFIG`, business context and HTTP interceptor patterns

## Frozen decisions
- Supabase Auth is identity/session only; FastAPI remains authoritative for tenant/RBAC decisions.
- Browser uses only Supabase URL + publishable key; never secret/service-role keys.
- Production API requests send `Authorization: Bearer <Supabase access token>`.
- Development mode must keep the current deterministic development headers/flow.
- Do not duplicate role/permission logic from backend claims.
## Required behavior
- Add a dedicated auth core/data-access boundary around `@supabase/supabase-js`.
- Restore and observe sessions safely across reloads; implement sign-in and sign-out.
- Add a focused login route/page consistent with the existing light visual system and NG-ZORRO rules, not a generic template.
- Protect product routes in staging/production; unauthenticated users go to login.
- Add an auth interceptor that sends Bearer tokens only to our configured API origin/base URL.
- Preserve the existing development header interceptor behavior without leaking it to deployed environments.
- Handle expired/refreshing sessions and auth errors without exposing sensitive details.
- Add tests for service, guard, interceptor and login behavior.

## Allowed scope
`apps/web`, workspace package/lock files if needed, relevant auth/security/config docs, and this task contract only.

## Out of scope
Backend/API implementation, business-role redesign, direct browser access to financial tables, storage migration, unrelated page redesigns, social OAuth providers unless strictly needed for the base architecture.

## STOP condition
Run relevant format/lint/typecheck/tests/build and visual-compliance checks. Commit coherent changes on this branch and report exact checks, changed files, dependency additions and blockers. Do not merge and do not modify `main`.