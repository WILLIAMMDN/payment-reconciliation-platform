# Repository Architecture v1.1

## Goal
Keep the monorepo understandable, enforce module boundaries, prevent giant files and prevent business logic from leaking into framework/UI layers.

## Canonical root structure

```text
/
├── AGENTS.md
├── README.md
├── apps/
│   ├── web/                 # Angular application
│   ├── api/                 # FastAPI modular monolith
│   └── worker/              # Async process shell; no duplicate domain logic
├── packages/
│   ├── design-tokens/       # framework-agnostic tokens
│   └── api-client/          # generated Angular/TS client from OpenAPI (later)
├── infra/
│   ├── docker/
│   ├── scripts/
│   └── supabase/            # Supabase CLI project: Edge Functions and their config
├── docs/
├── .agent/
│   ├── skills/
│   └── tasks/
├── .github/
│   ├── workflows/
│   ├── ISSUE_TEMPLATE/
│   └── pull_request_template.md
├── compose.yaml
├── pnpm-workspace.yaml
├── package.json
├── pnpm-lock.yaml
├── pyproject.toml
├── uv.lock
└── .env.example
```

Do not use `/frontend` and `/backend` aliases. Do not create miscellaneous root folders such as `/utils`, `/helpers`, `/common`, `/temp` or `/misc`.

## Angular structure

```text
apps/web/src/app/
├── app.config.ts
├── app.routes.ts
├── core/                    # singleton technical infrastructure only
│   ├── auth/
│   ├── http/
│   ├── config/
│   └── telemetry/
├── layout/                  # application shells and navigation
├── features/
│   ├── onboarding/
│   ├── dashboard/
│   ├── sales/
│   ├── payments/
│   ├── evidence/
│   ├── cash/
│   ├── reconciliation/
│   ├── reports/
│   ├── settings/
│   └── platform-admin/
└── shared/
    ├── ui/                  # genuinely reusable presentational components
    ├── directives/
    └── pipes/
```

Each feature grows internally by responsibility, only when needed:

```text
features/payments/
├── pages/                   # routed containers
├── ui/                      # feature-specific presentational components
├── data-access/             # API adapters, stores, queries
├── domain/                  # TS domain types, pure client rules
├── payments.routes.ts
└── public-api.ts
```

Rules:
- Pages orchestrate; they do not implement financial algorithms.
- `data-access` owns HTTP/state integration, not templates.
- Feature-specific UI stays in the feature. Do not dump it into `shared`.
- `shared` must never depend on a feature.
- Cross-feature imports use public APIs or shared contracts; no deep path imports into another feature.
- Do not create a global `services/` bucket.
- Do not create a global `models/` bucket.
- Standalone components by default.
- Lazy-load feature routes when appropriate.
- Business calculations must be pure/testable and never embedded in HTML templates.

## FastAPI modular-monolith structure

```text
apps/api/src/recon_api/
├── main.py
├── bootstrap/
│   ├── app_factory.py
│   └── lifecycle.py
├── core/
│   ├── config/
│   ├── database/
│   ├── logging/
│   ├── security/
│   ├── telemetry/
│   └── errors/
└── modules/
    ├── identity_access/
    ├── tenants/
    ├── branches/
    ├── registers/
    ├── shifts/
    ├── sales/
    ├── payments/
    ├── evidence/
    ├── extraction/
    ├── reconciliation/
    ├── anomalies/
    ├── closing/
    └── audit/
```

A domain module may contain these layers as it becomes non-trivial:

```text
modules/payments/
├── domain/
│   ├── entities.py
│   ├── value_objects.py
│   ├── enums.py
│   ├── policies.py
│   └── errors.py
├── application/
│   ├── commands/
│   ├── queries/
│   ├── dto.py
│   └── ports.py
├── infrastructure/
│   ├── models.py
│   ├── repositories.py
│   └── mappers.py
├── presentation/
│   ├── router.py
│   ├── schemas.py
│   └── dependencies.py
└── __init__.py
```

Do not create empty ceremonial layers. Add a layer/file when the module needs it, but preserve the dependency direction:
`presentation -> application -> domain`; infrastructure implements application/domain ports and is wired in bootstrap.

Forbidden patterns:
- `crud.py` containing all modules.
- one global `models.py` for the entire database.
- one global `schemas.py` for the entire API.
- routers calling SQLAlchemy directly for non-trivial operations.
- domain importing FastAPI, SQLAlchemy, Redis, boto or HTTP clients.
- transaction boundaries spread across multiple unrelated services.

## Worker structure

```text
apps/worker/src/recon_worker/
├── main.py
├── bootstrap.py
├── handlers/
└── jobs/
```

The worker is a process adapter. It must reuse application/domain capabilities rather than clone financial rules. If shared backend code becomes awkward to import, create a dedicated Python package through an ADR; do not copy code.

## File responsibility and size discipline
- One primary responsibility per file.
- Prefer composition over giant manager classes.
- A file growing beyond ~300–400 logical lines is a review signal, not an automatic failure; split by responsibility when cohesion drops.
- Public functions/classes need clear naming and typing.
- No `utils.py` dumping grounds. Utilities belong to the module that owns the concept; truly cross-cutting utilities require justification.
- No speculative abstractions or base classes with a single implementation.

## Dependency direction
Framework code depends inward; domain never depends outward.

```text
UI -> feature data access -> HTTP contract
FastAPI presentation -> application -> domain
infrastructure -----------^ implements ports
```

## Test placement
- Angular unit tests colocated with the unit under test.
- Feature integration tests under the feature or `apps/web/src/app/...` test harness.
- Playwright E2E under `apps/web/e2e/`.
- Python unit tests can mirror modules under `apps/api/tests/unit/`.
- Integration tests under `apps/api/tests/integration/`.
- Architecture/contract tests under `apps/api/tests/architecture/` and `tests/contracts/` when introduced.
