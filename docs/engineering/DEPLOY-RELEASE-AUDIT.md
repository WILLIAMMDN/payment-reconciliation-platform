# Qadra Beta Release Candidate: Deployment & Release Infrastructure Audit

**Date**: 2026-09-18
**Status**: Authoritative Operational Reference — Beta RC Finalized
**Finalized Beta RC Release Payload**: `245187d825737454cb5801a685741382b52eff55` (PR #54); `main` remains the authoritative branch for subsequent changes.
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
| **Backend API & Outbox** | Render Web Service | Service `payment-reconciliation-beta-api` | `main` (`245187d` finalized Beta RC) | LIVE on commit `245187d`. Render still nominally tracks `feat/beta-market-deploy`, but that branch is fast-forwarded to the same commit as `main`. | **RUNTIME ALIGNED / CONFIG DRIFT** |
| **Database Schema** | Supabase Cloud (PostgreSQL) | Project `okkbcwlxpqlkbqrzzeak` | Alembic HEAD `0019_review_extraction_binding` | Alembic revision `0019_review_extraction_binding`; `reconciliation_anomaly_resolutions` exists in production. | **ALIGNED** |
| **Queue / Cache** | Render Key-Value | `payment-reconciliation-beta-redis` | Internal standing Redis 7.4 instance | Standing instance active (`redis://red-daji956k1f9s73doo1ng:6379/0`). | **ALIGNED** |
| **OCR Pipeline** | Supabase Functions / Browser | Function `receipt-ocr` / client `tesseract.js` | Supabase Edge Function (OCR.space engine 2) + browser advisory | Local Tesseract retired from Render container per ADR-012/ADR-013. | **ALIGNED** |
| **Storage Buckets** | Supabase Storage | Project `okkbcwlxpqlkbqrzzeak` | `payment-evidence` (10 MiB, private) & `avatars` (5 MiB, private with RLS) | Private buckets provisioned and enforcing access boundaries. | **ALIGNED** |

---

## 3. Production Drift Analysis & Stale Documentation Correction

### 3.1 Contradictions Corrected in this Audit
1. **Render Tracking Branch**: Render is still configured to track `feat/beta-market-deploy`; however, on 2026-09-18 that branch was safely fast-forwarded without force to finalized `main@245187d`, and Render deployed that exact commit successfully. Runtime code is aligned; the remaining task is only to change the permanent Render branch setting to `main`.
2. **Live Database Head**: The previous `0017` production state has already been remediated. The deployed entrypoint applied `0018_reconciliation_anomaly_resolutions` and `0019_review_extraction_binding` before traffic, and live Supabase is now at `0019_review_extraction_binding`.
3. **Container Runtime Version**: Previous documentation referenced Python 3.13 for Render. The repository's Dockerfiles ([Dockerfile](file:///Dockerfile) and [infra/docker/beta.Dockerfile](file:///infra/docker/beta.Dockerfile)) and lockfile lock Python 3.12 (`python:3.12.12-slim-bookworm`).
4. **Render OCR Status**: Stale references suggesting Render runs OCR have been clarified. Render is strictly an API and outbox dispatcher runtime; OCR has been retired to Supabase Edge Functions and browser-local advisory OCR per ADR-012 and ADR-013.

### 3.2 Root Cause of Branch Drift
During earlier beta deployment experimentation, the feature branch `feat/beta-market-deploy` was configured directly in the Render dashboard. Subsequently, critical MVP capabilities were integrated into `main`:
- `83ec237`: Complete MVP anomaly resolution and backend hardening (`0018_reconciliation_anomaly_resolutions` and `0019_review_extraction_binding`).
- `9c7fda6`: MVP anomaly resolution and beta UX in Angular.
- `2da14d3` / `377b92a`: Continuous deployment to Firebase Hosting from `main`.
- `1b9fda9` / `82dedb9`: User profile settings and secured avatar storage.

That branch mismatch previously caused Firebase to serve newer frontend behavior while Render and Supabase lagged. On 2026-09-18 the temporary Render branch was first synchronized to `main@9c7fda6` to remove the dangerous runtime skew, then synchronized again to finalized Beta RC `main@245187d` after PR #54 merged. Render deployed `245187d` LIVE, Firebase deployed the same `main` revision successfully, and the final production smoke passed 10/10. The remaining task is configuration hygiene: point Render directly at `main` so the drift cannot recur.

---

## 4. Production Drift Elimination & Convergence Runbook

To transition the live production environment from `feat/beta-market-deploy` to `main` safely without downtime or data corruption:

### Step 1: Verify CI Gates on `main`
Ensure the target commit on `main` has green CI across all workflows:
- `Web CI`: visual compliance, lint, typecheck, unit tests, production build.
- `API CI`: locked uv dependencies, Alembic migrations from empty, pytest, Ruff check/format, mypy, app factory startup smoke.
- `Worker CI`: outbox integration tests, Ruff check/format, mypy, Docker Compose validation, local worker runtime smoke.

### Step 2: Update Render Web Service Branch Setting
1. Log in to the [Render Dashboard](https://dashboard.render.com).
2. Navigate to Web Service **`payment-reconciliation-beta-api`**.
3. Open **Settings** > **Build & Deploy** > **Branch**.
4. Change the tracked branch from `feat/beta-market-deploy` to **`main`**.
5. Save changes.

### Step 3: Verify Deployment After the Branch Setting Change
1. Let Render auto-deploy the current `main` revision after the branch setting is saved; use **Manual Deploy > Deploy latest commit** only if auto-deploy does not start.
2. Monitor build logs:
   - Base image: `python:3.12.12-slim-bookworm` with `uv:0.12.9`.
   - Dependency sync: `uv sync --locked --package recon-worker --no-dev`.
3. Monitor container deploy/startup logs:
   - [infra/docker/beta-entrypoint.sh](file:///infra/docker/beta-entrypoint.sh) executes `alembic --config apps/api/alembic.ini upgrade head` before application processes.
   - Production is already at `0019_review_extraction_binding`, so the expected steady-state result is **no pending migration**, not a replay of `0018`/`0019`.
   - Container then starts `recon-worker run` and `uvicorn recon_api.main:app`.

### Step 4: Execute Post-Deploy Smoke Verification
Immediately run the non-destructive smoke verification script against the live endpoints:
```bash
# On Linux / macOS / Git Bash:
./infra/scripts/smoke-deployment.sh

# On Windows via Qadra Dev Console:
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 smoke-live
```
All 10 assertions must report `[PASS]`, including the unauthenticated anomaly-resolution route check.

### Step 5: Deprecate Stale Feature Branch
Once Render has successfully deployed `main` and verified healthy:
```bash
git push origin --delete feat/beta-market-deploy
```
This ensures no automated tooling or operator can accidentally re-deploy stale code.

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
| **1** | **Monorepo CI Gates** | GitHub Actions workflows on `main` | `Web CI`, `API CI`, `Worker CI` all green | **PASS** | YES (must remain green) |
| **2** | **Firebase Hosting Deployment** | `firebase-hosting-merge.yml` run history | Live channel deployed from `main` | **PASS** | NO (verified live) |
| **3** | **Render Service Tracking Branch** | Render Dashboard Settings | Tracking branch is set to `main` | **ACTION REQUIRED** (`feat/beta-market-deploy` currently points to finalized runtime payload `245187d`) | **YES** |
| **4** | **Supabase Database Schema** | Alembic migration state | Head revision is `0019_review_extraction_binding` | **PASS** (`0019_review_extraction_binding`) | **NO** |
| **5** | **API Liveness Probe** | `curl https://.../health` | HTTP 200, `{"status":"alive"}` | **PASS** | NO |
| **6** | **API Database Readiness Probe** | `curl https://.../ready` | HTTP 200, `{"database":"available"}` | **PASS** | NO |
| **7** | **Protected Route Guard** | `curl -I https://.../api/v1/shifts/current` | HTTP 401 Unauthorized | **PASS** | NO |
| **8** | **SPA Shell & Cache Policy** | `curl -I https://qadra.web.app/` | HTTP 200, `no-cache, no-store, must-revalidate` | **PASS** | NO |
| **9** | **PWA Manifest & Assets** | `curl -I https://qadra.web.app/manifest.webmanifest` | HTTP 200, valid manifest and immutable chunks | **PASS** | NO |
| **10** | **OCR Runtime Isolation** | Inspect container & ADR-012/013 | Render container has no Tesseract; OCR runs at edge | **PASS** | NO |
| **11** | **Avatar Storage Privacy** | Supabase Storage `avatars` bucket | `public: false`, RLS enforced on `auth.uid()` | **PASS** | NO |
| **12** | **Full Smoke Suite** | `smoke-deployment.sh` / `smoke-live` | 10/10 checks pass | **PASS** | NO |

**Release State**:
- **Finalized release payload**: Qadra Beta RC is commit `245187d` from PR #54; it merged after Web, API, and Worker CI passed, including PostgreSQL-backed migration regressions. `main` remains authoritative for later documentation or product changes.
- **Live runtime alignment**: Render API `245187d`, Firebase frontend `245187d`, and database `0019` are aligned. Final production smoke passed 10/10 and Qadra PWA branding is live. The only remaining release-infrastructure blocker is the permanent Render branch setting (`feat/beta-market-deploy` → `main`).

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
- **Target Tracking Branch**: `main` (current Render configuration still tracks `feat/beta-market-deploy`, which points to finalized runtime payload `245187d`)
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
