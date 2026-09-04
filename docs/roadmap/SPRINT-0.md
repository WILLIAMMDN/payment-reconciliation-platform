# Sprint 0 — foundation

## S0-01 Repo & tooling
Monorepo, Node/Python tooling, formatters, lint, commit conventions.

## S0-02 Angular shell
Angular 22, NG-ZORRO 22, routing, layout light-only, design tokens, auth guard placeholder.

## S0-03 FastAPI shell
App factory, routers, settings, error model, health/readiness, OpenAPI.

## S0-04 PostgreSQL
Docker Compose, SQLAlchemy, Alembic, base models, tenant context.

## S0-05 Identity
OIDC dev setup or auth boundary stub; roles and permission model.

## S0-06 Storage
MinIO dev, presigned upload flow, MIME/size validation.

## S0-07 Redis/outbox worker
Redis, worker skeleton, outbox publisher skeleton.

## S0-08 Observability
Structured logs, request_id, OpenTelemetry hooks, basic metrics.

## S0-09 CI
Frontend lint/typecheck/test/build; backend lint/type/test/migrations check; dependency/security scan.

## Exit criteria
- One command boots local stack.
- Migration from empty DB works.
- Angular talks to `/health` through configured environment.
- Tenant-aware request context exists.
- CI green.
- No product feature beyond a thin health/auth shell.
