# AGENTS.md — mandatory engineering rules v1.1

## Product
Build a SaaS platform for sales, payments, evidence, reconciliation and cash closing. It is not merely a receipt reader.

## Canonical engineering references
Before coding, task contracts must point to the smallest relevant documents. Repository organization is defined by `docs/engineering/REPOSITORY-ARCHITECTURE.md`; Git/GitHub by `docs/engineering/GIT-WORKFLOW.md`; quality by `docs/engineering/CODE-QUALITY.md`.

## Frozen Sprint 0 stack
- Angular 22 + TypeScript strict
- NG-ZORRO 22
- Capacitor later for mobile shell
- FastAPI + Python 3.12+
- PostgreSQL
- SQLAlchemy + Alembic
- Redis
- S3-compatible storage; MinIO local
- Docker Compose
- OpenTelemetry baseline
- pnpm for JavaScript workspace
- uv + pyproject/uv.lock for Python

## Repository structure
Use `/apps/web`, `/apps/api`, `/apps/worker`, `/packages`, `/infra`, `/docs`, `/.agent`, `/.github`.
Never replace them with `/frontend`, `/backend`, generic `/utils` or catch-all root folders.

## Financial invariants
1. Evidence analyzed != funds confirmed.
2. Money never uses float.
3. Financial records are not silently deleted; reversals/voids are explicit and audited.
4. Critical mutations must be protected from retries when specified.
5. Multi-tenancy from day one.
6. Do not invent financial states/fields/rules.
7. If ambiguity affects money, authorization, reversal, close or reconciliation: stop that part and report.

## Code organization
- Separate framework, application and domain responsibilities.
- No giant single-file implementations.
- No global `crud.py`, `models.py`, `schemas.py`, `services.py` dumping grounds.
- No business algorithms in Angular templates or FastAPI routers.
- Reuse domain rules; do not duplicate them between API and worker.
- Do not introduce abstractions without a current use case.

## UI
Light-only v1. Primary Blue #255DFF; Action Lime #B8FF00. NG-ZORRO is infrastructure, not visual identity. No dark mode, glassmorphism, decorative blur/transparency, gradients, neumorphism, neon/glow, ubiquitous pills, excessive radius, generic bento dashboards or indiscriminate floating cards.

## Dependencies
Do not add dependencies casually. Explain purpose, verify license/maintenance, prefer platform/framework features, and use ADR for architecture-impacting choices.

## Git/agent discipline
- Agents automate routine Git/GitHub operations when credentials permit.
- Feature work uses short-lived branches and PRs.
- Two agents never edit the same worktree concurrently.
- Each task has explicit allowed scope and STOP condition.
- At end: format/lint/typecheck/tests/build as relevant, list changes, risks and blockers. Never claim checks that were not run.
