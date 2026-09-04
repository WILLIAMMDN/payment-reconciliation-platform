# Sprint 0 — Foundation

## S0-01 Repo & tooling
*Status: Completed (Foundation bootstrap) / Hardening Pending*
Monorepo, Node/Python tooling, formatters, lint, commit conventions, workspace scripts.

## S0-02 Angular shell
*Status: Completed (Merged in AG-002)*
Angular 22, NG-ZORRO 22, routing, layout light-only, design tokens, auth guard placeholder.

## S0-03 FastAPI shell
*Status: Completed (Merged in CX-001 / CX-001-FIX-01)*
App factory, routers, settings, error model, health/readiness, OpenAPI.

## S0-04 PostgreSQL
*Status: Pending*
Docker Compose, SQLAlchemy, Alembic, base models, tenant context.

## S0-05 Identity
*Status: Pending*
OIDC dev setup or auth boundary stub; roles and permission model.

## S0-06 Storage
*Status: Pending*
MinIO dev, presigned upload flow, MIME/size validation.

## S0-07 Redis/outbox worker
*Status: Pending*
Redis, worker skeleton, outbox publisher skeleton.

## S0-08 Observability
*Status: Pending*
Structured logs, request_id, OpenTelemetry hooks, basic metrics.

## S0-09 CI
*Status: Pending*
Frontend lint/typecheck/test/build; backend lint/type/test/migrations check; dependency/security scan.

## Exit criteria
- One command boots local stack.
- Migration from empty DB works.
- Angular talks to `/health` through configured environment.
- Tenant-aware request context exists.
- CI green.
- No product feature beyond a thin health/auth shell.
