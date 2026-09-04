# v1.1 Corrections

- Canonical repository structure is `/apps/web`, `/apps/api`, `/apps/worker`; report-derived `/frontend` and `/backend` structure is rejected.
- Codex role changed from review-only to backend/domain implementation ownership.
- Git/GitHub setup is agent-automated when credentials permit.
- pnpm selected for JS monorepo; uv selected for Python environment/lockfile.
- Keycloak is not required in Sprint 0; auth boundary remains replaceable.
- Financial semantic gaps discovered in readiness report are blockers for the affected Vertical Slice 01 logic, but not for repository/Sprint-0 foundation.
