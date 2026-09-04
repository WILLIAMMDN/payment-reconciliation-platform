# Agent Execution Queue v1.1

## Operating Model & Roles

- **Assistant / Coordinator (ChatGPT / User)**: Product Owner, System Architect, and Technical Coordinator. Defines product truth, architecture decisions, task contracts, and acceptance criteria.
- **Antigravity**: Principal builder for Frontend / Web Platform UI, scaffolding, integration plumbing, frontend tests, and repository platform tooling when assigned.
- **Codex**: Principal builder for Backend / Domain Platform, database, migrations, transactions, idempotency, reconciliation, financial invariants, and backend tests.

Both agents are full production builders operating on short-lived branches with isolated worktrees. Secondary targeted cross-reviews occur only when explicitly contracted.

---

## Queue Status

### 1. Completed Tasks

- **FOUNDATION-001**: Repo bootstrap and initial workspace layout.
- **FOUNDATION-002**: Engineering Source of Truth v1.0.
- **FOUNDATION-002B**: Repository Architecture & Architectural Decisions v1.1.
- **COLLAB-001**: Multi-Agent Operating Model & Git workflow.
- **AG-002**: Web Platform Foundation — Angular 22 + NG-ZORRO 22 (`apps/web`, routing, light layout, tokens, auth shell).
- **CX-001**: API Platform Foundation — FastAPI (`apps/api`, app factory, routers, settings, error model, health/readiness, OpenAPI).
- **CX-001-FIX-01**: API Platform Foundation Fixes (standardized imports, router prefix normalization, test suite alignment).
- **REVIEW-001**: Pre-Merge Cross-Foundation Audit (read-only audit of AG-002 and CX-001 before integration).
- **INTEGRATE-001**: Merge Web/API Foundations and Validate Integrated Main (clean integration of PR #2 and PR #1 into `main`).

### 2. Current Task

- **GOV-001**: Source-of-Truth Governance Consistency Cleanup (eliminating obsolete single-builder/review queue references, updating lockfile architecture diagrams, and aligning documentation across all agent guides).

### 3. Upcoming Tasks (Roadmap)

Platform foundations must be completed before starting the financial domain:

1. **Platform Tooling & Runtime Hardening**:
   - Monorepo tooling harmonization (Node/pnpm scripts, Python/uv workspace scripts, linting/formatting baseline verification).
2. **CI Workflow Setup**:
   - Automated GitHub Actions for frontend (lint, typecheck, test, build) and backend (ruff, mypy/pyright, pytest, lockfile checks).
3. **PostgreSQL & Alembic Base Foundation**:
   - Docker Compose services (`db`, `redis`, `minio`), SQLAlchemy 2.x base models, multi-tenant context boundary, and initial migration scripts.
4. **Tenancy, Auth & Security Boundaries**:
   - Tenant isolation middleware, RBAC definition, secure credential/session handling stubs.
5. **Object Storage & Async Worker**:
   - MinIO / S3 client integration for payment receipts, Redis worker skeleton, and transactional outbox.
6. **API Client & Shared Contracts**:
   - OpenAPI-driven TypeScript client in `packages/api-client` consumed by `apps/web`.
7. **Financial ADRs Resolution**:
   - Detailed architectural decisions for financial invariant enforcement (ADR-002 through ADR-009).
8. **Vertical Slice 01 (Sales & Payment Evidence Intake)**:
   - First end-to-end slice, permitted ONLY after platform foundations, tenant boundary, and financial invariants are proven solid.

---

## Mandatory Financial Invariant Blockers

Vertical Slice 01 and subsequent financial feature implementations MUST NOT proceed until the following financial rules and architectural guarantees are codified and respected:

1. **Evidence Analyzed != Funds Confirmed**:
   - OCR/AI extraction is unverified evidence until human confirmation or verified bank reconciliation.
2. **Never Use Floating Point Numbers for Money**:
   - All monetary amounts must strictly use integers (cents/minor units) or `Decimal` with explicit rounding rules.
3. **No Silent Financial Deletion**:
   - Transactions and financial records are never deleted. Reversals, adjustments, and voids must be explicit, audited, and immutable.
4. **Cash Closing Concurrency & Post-Close Mutations**:
   - Closed cash sessions cannot accept new transactions, backdated mutations, or concurrent closes without an explicit audit dispute workflow.
5. **Idempotency on Critical Mutations**:
   - Every financial mutation (payments, voiding, closes) requires mandatory idempotency keys to prevent double-charging or duplicate entries on retries.
6. **Multi-Tenancy From Day One**:
   - Strict tenant isolation enforced at the database and query layer. Zero cross-tenant leakage.
7. **No Invented Financial States**:
   - Use only canonical, agreed-upon financial domain states (e.g. Draft, Pending, Confirmed, Reconciled, Disputed, Voided).
8. **Ambiguity STOP Rule**:
   - If ambiguity affects money calculation, authorization, reversal, cash close, or reconciliation: STOP immediately and report.
