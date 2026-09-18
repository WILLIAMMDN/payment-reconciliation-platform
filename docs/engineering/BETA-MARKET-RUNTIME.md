# Beta Market Runtime Topology

Operational topology for the Qadra Beta Release Candidate.

## Core Runtime Tiers

1. **Web Client (PWA)**:
   - **Platform**: Firebase Hosting (`payment-reconciliation-beta-pe`, site `qadra`).
   - **Artifact**: Angular 22 production SPA bundle (`apps/web/dist/web/browser`).
   - **Deployment**: Automated on push to `main` via [.github/workflows/firebase-hosting-merge.yml](file:///docs/engineering/DEPLOY-RELEASE-AUDIT.md).
   - **Cache Policy**: `no-cache` / `no-store` on HTML shell; `public,max-age=31536000,immutable` on hashed JS/CSS assets.

2. **Backend API & Outbox Dispatcher**:
   - **Platform**: Render Web Service (`payment-reconciliation-beta-api`).
   - **Container Runtime**: Python 3.12 slim (`infra/docker/beta.Dockerfile`), non-root execution.
   - **Supervision**: Co-located FastAPI HTTP server and transactional outbox dispatcher (`recon-worker run`) supervised by [infra/docker/beta-entrypoint.sh](file:///infra/docker/beta-entrypoint.sh).
   - **Migrations**: Automatically executes `alembic upgrade head` before process startup.
   - **Probes**: Public liveness `GET /health` (200), readiness `GET /ready` (200 with database check).

3. **Database, Auth & Storage**:
   - **Platform**: Supabase Cloud (`okkbcwlxpqlkbqrzzeak`).
   - **PostgreSQL**: Multi-tenant relational schema (target Alembic HEAD `0019_review_extraction_binding`).
   - **Auth**: Supabase Auth with asymmetric RS256 JWKS validation.
   - **Storage Buckets**: Strictly private `payment-evidence` (10 MiB, image only) and `avatars` (5 MiB, user folder isolation `auth.uid()`).

4. **Event Queue & Stream**:
   - **Platform**: Render Key-Value Redis (`payment-reconciliation-beta-redis`).
   - **Purpose**: Internal event stream transport for transactional outbox dispatch (`recon:events`).

5. **OCR Pipeline (External to Render)**:
   - **Retirement from Render**: Local Tesseract OCR was retired from the Render container per [ADR-012](file:///docs/adr/ADR-012-retire-render-ocr.md). Render no longer downloads receipt images, preprocesses pixels, or executes Tesseract.
   - **Edge & Browser OCR**: Online extraction is executed via Supabase Edge Function `receipt-ocr` integrating with OCR.space (engine 2 per [ADR-013](file:///docs/adr/ADR-013-ocr-space-edge-gateway.md)) and client-side browser-local advisory OCR via `tesseract.js` ([ADR-011](file:///docs/adr/ADR-011-browser-local-advisory-ocr.md)).
   - **Invariant**: OCR extraction is non-authoritative evidence analysis and never automatically confirms financial funds.

## Operational Source of Truth & Live Drift Status

- **Authoritative Source Branch**: `main`.
- **Verified Runtime Alignment (2026-09-18)**: Render is LIVE on Qadra Beta RC commit `245187d`; Supabase remains at Alembic `0019_review_extraction_binding`; Firebase Hosting successfully deployed the same `main@245187d` release. Post-deploy smoke verification passed 10/10.
- **Remaining Configuration Drift**: Render still nominally tracks `feat/beta-market-deploy`, which has been fast-forwarded without force to finalized runtime payload `245187d`. There is no runtime-code drift; only the permanent Render branch setting still needs to be changed to `main` before the temporary beta branch can be removed.
- **Remediation**: Refer to [DEPLOY-RELEASE-AUDIT.md](file:///docs/engineering/DEPLOY-RELEASE-AUDIT.md) for the permanent branch-convergence runbook and Release Candidate checklist.
