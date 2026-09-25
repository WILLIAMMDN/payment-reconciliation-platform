# Qadra Beta Release Candidate: Deployment & Release Infrastructure Audit

**Date**: 2026-09-25
**Status**: Authoritative Operational Reference — Production RC Verified by Issue #64
**Verified Production RC Payload**: `41168bb249022537af04e6570aa7fe0dd979cf7d`; `main` is the sole authoritative branch.
**Identity Rule**: Qadra is NOT DAEMON.

---

## 1. Release Invariants and Golden Rules

> [!CRITICAL]
> **OPERATIONAL INVARIANTS FOR BETA RELEASE CANDIDATE**:
> 1. **Trunk as Sole Source of Truth**: `main` is the sole authoritative branch for all production and beta deployments. No feature branch, experimental worktree branch, or temporary deployment branch may remain permanently tracked by production services.
> 2. **Monorepo CI Gates**: `main` must maintain all continuous integration gates green (`Web CI`, `API CI`, `Worker CI`) before releasing.
> 3. **Database Schema Consistency**: Application runtime code must never run against an older database schema. The container entrypoint must apply pending Alembic migrations idempotently before exposing HTTP ports or starting background workers.
> 4. **Financial Safety Invariants**:
>    - Evidence analyzed != funds confirmed. OCR is strictly advisory.
>    - Money never uses floating-point numbers (`Decimal` / `NUMERIC` only).
>    - Financial mutations are protected by idempotency keys and append-only audits.
>    - Reversals and voids are explicit and audited; records are never silently deleted.
>    - Multi-tenancy is enforced from day one via server-validated `business_id`.
> 5. **Co-located Beta Architecture**: In Beta RC, FastAPI and the generic outbox dispatcher remain co-located in a single container supervised by [infra/docker/beta-entrypoint.sh](file:///infra/docker/beta-entrypoint.sh). Do not split API and worker into separate infrastructure services until post-beta scaling requires it.

---

## 2. Infrastructure & Topology Audit: Desired State vs. Verified Live State

This matrix contrasts the **Repository-Authoritative Desired Topology** (frozen on `main`) against the **Verified Live State** actively running in production infrastructure.

| Service Component | Hosting Platform | Target Resource / Project | Desired Source Branch & Revision | Verified Live State (Active Environment) | Drift Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Web Frontend (PWA)** | Firebase Hosting | Site `qadra` in project `payment-reconciliation-beta-pe` | `main` (auto via `.github/workflows/firebase-hosting-merge.yml`) | Deployed automatically on merge to `main`. Serving latest Angular 22 app shell. | **ALIGNED** |
| **Backend API & Outbox** | Render Web Service | Service `payment-reconciliation-beta-api` | `main` (`41168bb` verified Production RC) | LIVE on commit `41168bb`; Render tracks `main`. | **ALIGNED** |
| **Database Schema** | Supabase Cloud (PostgreSQL) | Project `okkbcwlxpqlkbqrzzeak` | Alembic HEAD `0023_external_pos_fk_indexes` | Alembic revision `0023_external_pos_fk_indexes`; external POS tables and required foreign-key indexes exist in production. | **ALIGNED** |
| **Queue / Cache** | Render Key-Value | `payment-reconciliation-beta-redis` | Internal standing Redis 7.4 instance | Standing instance active (`redis://red-daji956k1f9s73doo1ng:6379/0`). | **ALIGNED** |
| **OCR Pipeline** | Supabase Functions / Browser | Function `receipt-ocr` / client `tesseract.js` | Supabase Edge Function (OCR.space engine 2) + browser advisory | Local Tesseract retired from Render container per ADR-012/ADR-013. | **ALIGNED** |
| **Storage Buckets** | Supabase Storage | Project `okkbcwlxpqlkbqrzzeak` | `payment-evidence` (10 MiB, private) & `avatars` (5 MiB, private with RLS) | Private buckets provisioned and enforcing access boundaries. | **ALIGNED** |

---

## 3. Production Drift Resolution

The historical Render branch drift was resolved before this verification. As of 2026-09-25:

1. **Render Tracking Branch**: `payment-reconciliation-beta-api` tracks the authoritative `main` branch and is LIVE on `41168bb`.
2. **Live Database Head**: Supabase project `okkbcwlxpqlkbqrzzeak` is at the sole Alembic head `0023_external_pos_fk_indexes`.
3. **Container Runtime Version**: The repository Dockerfiles ([Dockerfile](file:///Dockerfile) and [infra/docker/beta.Dockerfile](file:///infra/docker/beta.Dockerfile)) use Python 3.12 (`python:3.12.12-slim-bookworm`).
4. **Render OCR Status**: Render is strictly an API and outbox dispatcher runtime; OCR runs in the Supabase Edge Function and as browser-local advisory analysis per ADR-012 and ADR-013.
5. **Frontend Artifact**: Firebase Hosting serves `index.html`, `styles-3EYJN76L.css`, and `main-EWSPBNUJ.js` byte-identical to the production build generated from `main@41168bb`.

The obsolete feature branch remains historical context only and must not be merged or restored as a deployment source.

---

## 4. Issue #64 Release-Candidate Verification Record

GitHub Actions could not execute because the repository's self-hosted `qadra` runner was unavailable. The exact `main@41168bb` tree was therefore verified directly in the Codex environment with lockfile-only dependency installation and isolated PostgreSQL, Redis, and MinIO services.

- **Web**: visual compliance passed across 313 files; lint and strict typecheck passed; 814 tests in 90 files passed; production build passed.
- **API**: migration from an empty PostgreSQL database reached `0023_external_pos_fk_indexes`; 447 tests passed; Ruff check and format passed; strict mypy passed across 317 source files; application-factory startup passed.
- **Worker**: migrations reached current head on a fresh PostgreSQL database; 12 tests passed; Ruff check and format passed; strict mypy passed across 30 source files; Docker Compose validation and isolated runtime smoke passed.
- **Production**: the non-destructive smoke suite passed 10/10, covering liveness, readiness, authentication boundaries, Firebase app shell and SPA routing, manifest, immutable asset caching, and Supabase gateway protection.
- **Schema**: `alembic heads` and the migrated database both report the single head `0023_external_pos_fk_indexes`.

No runtime or financial behavior changes were required.

---

## 5. Non-Destructive Post-Deploy Smoke Tooling

To verify live operational readiness across all tiers without requiring authentication tokens or mutating state, use:
- **Bash Script**: [infra/scripts/smoke-deployment.sh](file:///infra/scripts/smoke-deployment.sh)
- **PowerShell Command**: `powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 smoke-live`

### Automated Checks Performed:
1. **API Liveness Probe (`GET /health`)**:
   - Expects `HTTP 200` with payload `{"status":"alive"}`. Validates Uvicorn process factory and HTTP routing.
2. **API Readiness Probe (`GET /ready`)**:
   - Expects `HTTP 200` with payload `{"status":"ready","database":"available"}`. Validates active async connection pool to Supabase PostgreSQL.
3. **API Auth Boundary Enforcement (`GET /api/v1/shifts/current`)**:
   - Sends unauthenticated request. Expects `HTTP 401 Unauthorized` with RFC 7807 problem details (`"application_code":"authentication_required"`). Proves router is mounted and security middleware guards protected business routes (not 404 or 500).
4. **Anomaly Resolution Route Protection (`POST /api/v1/shifts/{shift_id}/anomalies/{anomaly_id}/resolve`)**:
   - Sends a syntactically valid unauthenticated request with dummy UUIDs and an idempotency key. Expects `HTTP 401 Unauthorized` with `authentication_required`. This proves the RC endpoint is mounted and auth-protected without mutating state.
5. **Firebase App Shell (`GET /`)**:
   - Expects `HTTP 200`, `Content-Type: text/html`, and presence of `<app-root>`.
6. **App Shell Cache Policy (`HEAD /`)**:
   - Verifies `Cache-Control` header contains `no-cache` or `no-store` to ensure users never cache stale SPA HTML.
7. **SPA Client Routing Rewrite (`GET /auth/login`)**:
   - Expects `HTTP 200` and HTML shell containing `<app-root>`. Confirms Firebase Hosting rewrites clean URLs to `/index.html`.
8. **PWA Manifest (`GET /manifest.webmanifest`)**:
   - Expects `HTTP 200` and `Cache-Control` containing `max-age=3600` or `public`.
9. **Static Assets Immutable Caching**:
   - Extracts hashed script (`main-*.js` or `chunk-*.js`) from shell and verifies `Cache-Control` includes `public,max-age=31536000,immutable`.
10. **Supabase Edge Gateway Reachability (`GET /rest/v1/`)**:
   - Expects `HTTP 401 Unauthorized` with `UNAUTHORIZED_MISSING_API_KEY`, verifying cloud edge gateway is reachable and enforcing API key restrictions.

---

## 6. Orchestrator Release Candidate (RC) Go / No-Go Checklist

| # | Check / Requirement | Verification Method | Target Criteria | Current Status | Blocker? |
| :---: | :--- | :--- | :--- | :---: | :---: |
| **1** | **Monorepo Quality Gates** | Direct execution on exact `main` while the self-hosted runner is unavailable | Web, API, and Worker gates all green | **PASS** | NO |
| **2** | **Firebase Hosting Deployment** | `firebase-hosting-merge.yml` run history | Live channel deployed from `main` | **PASS** | NO (verified live) |
| **3** | **Render Service Tracking Branch** | Render Dashboard Settings | Tracking branch is set to `main` | **PASS** (`main`, backend `41168bb`) | **NO** |
| **4** | **Supabase Database Schema** | Alembic migration state | Head revision is `0023_external_pos_fk_indexes` | **PASS** (`0023_external_pos_fk_indexes`) | **NO** |
| **5** | **API Liveness Probe** | `curl https://.../health` | HTTP 200, `{"status":"alive"}` | **PASS** | NO |
| **6** | **API Database Readiness Probe** | `curl https://.../ready` | HTTP 200, `{"database":"available"}` | **PASS** | NO |
| **7** | **Protected Route Guard** | `curl -I https://.../api/v1/shifts/current` | HTTP 401 Unauthorized | **PASS** | NO |
| **8** | **SPA Shell & Cache Policy** | `curl -I https://qadra.web.app/` | HTTP 200, `no-cache, no-store, must-revalidate` | **PASS** | NO |
| **9** | **PWA Manifest & Assets** | `curl -I https://qadra.web.app/manifest.webmanifest` | HTTP 200, valid manifest and immutable chunks | **PASS** | NO |
| **10** | **OCR Runtime Isolation** | Inspect container & ADR-012/013 | Render container has no Tesseract; OCR runs at edge | **PASS** | NO |
| **11** | **Avatar Storage Privacy** | Supabase Storage `avatars` bucket | `public: false`, RLS enforced on `auth.uid()` | **PASS** | NO |
| **12** | **Full Smoke Suite** | `smoke-deployment.sh` / `smoke-live` | 10/10 checks pass | **PASS** | NO |

**Release State**:
- **Verified release payload**: Qadra Production RC is `main@41168bb249022537af04e6570aa7fe0dd979cf7d`.
- **Live runtime alignment**: Render API `41168bb`, the byte-identical Firebase frontend build, and database head `0023_external_pos_fk_indexes` are aligned. The production smoke passed 10/10 and no release-infrastructure blocker was observed.

---

## 7. Component Deep Dive & Deployment Details

### 7.1 Firebase Hosting (Angular PWA)
- **Configuration Files**:
  - [.firebaserc](file:///.firebaserc): Target project `payment-reconciliation-beta-pe`.
  - [firebase.json](file:///firebase.json): Configured with site `qadra`, public root `apps/web/dist/web/browser`, SPA rewrites to `/index.html`, and immutable asset caching.
- **Production Environment**:
  - [environment.production.ts](file:///apps/web/src/environments/environment.production.ts) configures:
    - `apiBaseUrl`: `https://payment-reconciliation-beta-api.onrender.com/api/v1`
    - `supabaseUrl`: `https://okkbcwlxpqlkbqrzzeak.supabase.co`
    - `supabasePublishableKey`: Public browser key (safe to distribute).
- **Automation**:
  - [.github/workflows/firebase-hosting-merge.yml](file:///.github/workflows/firebase-hosting-merge.yml) executes continuous deployment to the Firebase Hosting live channel (`qadra`) on every push to `main` using repository secret `FIREBASE_SERVICE_ACCOUNT_PAYMENT_RECONCILIATION_BETA_PE`.

### 7.2 Backend / API (Render Web Service)
- **Live Endpoint**: `https://payment-reconciliation-beta-api.onrender.com`
- **Tracked Repository**: `WILLIAMMDN/payment-reconciliation-platform`
- **Tracking Branch**: `main` (verified 2026-09-25; backend payload `41168bb`)
- **Runtime Configuration**:
  - Multi-stage Docker build based on Python 3.12 ([Dockerfile](file:///Dockerfile) / [infra/docker/beta.Dockerfile](file:///infra/docker/beta.Dockerfile)).
  - Startup script: [infra/docker/beta-entrypoint.sh](file:///infra/docker/beta-entrypoint.sh).
  - Automatically runs `alembic --config apps/api/alembic.ini upgrade head` before booting application processes.
  - Co-locates `recon-worker run` (transactional outbox dispatcher) and `uvicorn recon_api.main:app`.
  - Probes:
    - Liveness: `GET /health` (HTTP 200)
    - Readiness: `GET /ready` (HTTP 200 when database ping succeeds, HTTP 503 if unavailable)

### 7.3 Supabase (Auth, PostgreSQL, Storage & Functions)
- **Project Ref**: `okkbcwlxpqlkbqrzzeak`
- **Project URL**: `https://okkbcwlxpqlkbqrzzeak.supabase.co`
- **Storage Buckets**:
  - `payment-evidence`: Private financial receipts bucket (10 MiB, strict cryptographic verification; never mixed with personal avatars).
  - `avatars`: Private user avatar bucket (5 MiB, JPEG/PNG/WebP, single-depth user folder isolation `<AUTH_USER_ID>/<filename>`).
- **Storage Policies & RLS**:
  - Enforced on `storage.objects` for `bucket_id = 'avatars'`.
  - Authenticated user can SELECT, INSERT, UPDATE, DELETE only within their own folder: `(storage.foldername(name))[1] = auth.uid()::text`.
  - Strict path traversal mitigation: `name NOT LIKE '%..%'` and `array_length(storage.foldername(name), 1) = 1`.
  - Public access is disabled (`storage.buckets.public = false`).
- **Edge Functions**:
  - Configured in [infra/supabase/config.toml](file:///infra/supabase/config.toml).
  - Function `receipt-ocr` acts as the secure gateway to OCR.space engine 2 (ADR-013).
