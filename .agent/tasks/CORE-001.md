# CORE-001 — Business context and tenant isolation foundation

## Owner
Codex

## Baseline and branch
- baseline: `9e284bf` (`feat/cx-002-database-foundation`)
- branch: `feat/cx-003-business-context`

## Required reads
- `/AGENTS.md`
- `/docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `/docs/engineering/GIT-WORKFLOW.md`
- `/docs/engineering/CODE-QUALITY.md`
- `/docs/architecture/TENANCY.md`
- `/docs/architecture/SECURITY.md`
- `/docs/database/CONVENTIONS.md`
- `/.agent/skills/fastapi-module.md`
- `/.agent/skills/postgres-financial.md`
- `/.agent/skills/testing-quality.md`

## Objective
Create the minimum business ownership and request context needed before persisting sales,
payments, cash movements, or closings.

## In scope
- `Business`, `Membership`, and `BusinessRole` (`OWNER`, `ADMIN`, `WORKER`)
- minimal identity persistence and an encapsulated development/test identity provider
- explicit `current_user` and validated `current_business` request dependencies
- application-level cross-business isolation through membership validation
- migrations for `users`, `businesses`, and `memberships`
- `GET /api/v1/businesses/current`
- unit, HTTP contract, PostgreSQL integration, migration, and rollback verification

## Out of scope
Financial tables and workflows, RLS, Keycloak/OIDC implementation, enterprise RBAC, CRUD
administration, branches, registers, billing, Redis, MinIO, and workers.

## STOP
Stop after the business context foundation is verified. Do not begin sale, payment, cash, or
closing implementation.
