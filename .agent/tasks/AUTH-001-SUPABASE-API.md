# AUTH-001 — Supabase Auth API

## Objective
Replace production authentication stub with Supabase Auth JWT verification while preserving development/test identity and all existing product authorization.

## Canonical references
- `AGENTS.md`
- `docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `docs/engineering/GIT-WORKFLOW.md`
- `docs/engineering/CODE-QUALITY.md`
- `docs/architecture/SECURITY.md`
- `docs/security/PERMISSIONS.md`

## Frozen decisions
- Supabase provides authentication only; local `users`, `memberships`, RBAC and financial authorization remain authoritative.
- Use Supabase JWT `sub` UUID as `CurrentUser.id`.
- Verify asymmetric JWTs locally from the project JWKS endpoint; enforce signature, issuer, expiry and authenticated audience.
- Never use or expose Supabase secret/service-role keys in application clients.
- Preserve `DevelopmentIdentityProvider` for development/test only.
## Required behavior
- Accept `Authorization: Bearer <access-token>` in deployed environments.
- Reject missing, malformed, expired, wrong-issuer, wrong-audience or unverifiable tokens with the existing stable authentication error envelope.
- Provision the minimal local `users` anchor idempotently on first valid authentication so existing foreign keys remain valid.
- Do not store passwords, refresh tokens or access tokens.
- Keep authentication outside product routers.
- Add typed settings/env examples without committing secrets.
- Add focused unit/integration tests and update security/API documentation plus an ADR if dependency/architecture policy requires it.

## Allowed scope
`apps/api`, relevant root dependency lock/config, `.env.example`, auth/security/API docs, and this task contract only.

## Out of scope
Angular UI, Supabase dashboard/project creation, role redesign, RLS as replacement for backend RBAC, storage migration, reconciliation logic, unrelated refactors.

## STOP condition
Run relevant format/lint/typecheck/tests. Commit coherent changes on this branch and report exact checks, changed files, dependency additions and blockers. Do not merge and do not modify `main`.