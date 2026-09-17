# Qadra Deployment & Release Infrastructure Audit

**Date**: 2026-09-16  
**Status**: Authoritative Reference  
**Scope**: Personal Profile Avatar Storage (`feat/user-profile-infra`), Web Client, FastAPI Backend, and Supabase Services.

---

## 1. Release Invariants and Golden Rules

> [!CRITICAL]
> **NO DEPLOY TO PRODUCTION / BETA** until all of the following conditions are met:
> 1. Infrastructure PR (`feat/user-profile-infra`) passes all quality gates, tests, and receives review approval.
> 2. Web Profile PR (`feat/user-profile-settings`) passes all quality gates, tests, and receives review approval.
> 3. Both PRs are integrated (merged) into `main`.
> 4. The consolidated `main` branch passes all monorepo CI workflows (`Web CI`, `API CI`, `Worker CI`).

---

## 2. Infrastructure & Service Topology Audit

| Service Component | Hosting Platform | Project / Service ID | Source Branch | Automation Level |
| :--- | :--- | :--- | :--- | :--- |
| **Web Frontend (PWA)** | Firebase Hosting | Site `qadra` in project `payment-reconciliation-beta-pe` | `main` | Automated via GitHub Actions (`firebase-hosting-merge.yml`) on push to `main` |
| **Backend / API** | Render Web Service | `payment-reconciliation-beta-api` | `main` | Git webhook / Dashboard |
| **Queue / Cache** | Render Key-Value | `payment-reconciliation-beta-redis` | N/A | Standing instance |
| **Auth & Storage & DB** | Supabase Cloud | Project `okkbcwlxpqlkbqrzzeak` (`https://okkbcwlxpqlkbqrzzeak.supabase.co`) | `main` | CLI / Dashboard SQL Editor |
| **Edge Functions** | Supabase Functions | `receipt-ocr` (`infra/supabase/functions/`) | `main` | Supabase CLI deploy |

---

## 3. Component Deep Dive & Deployment Procedures

### 3.1 Firebase Hosting (Angular PWA)
- **Configuration Files**:
  - [.firebaserc](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/.firebaserc): Target project `payment-reconciliation-beta-pe`.
  - [firebase.json](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/firebase.json): Configured with site `qadra`, public root `apps/web/dist/web/browser`, SPA rewrites to `/index.html`, and immutable asset caching.
- **Production Environment**:
  - [environment.production.ts](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/apps/web/src/environments/environment.production.ts) configures:
    - `apiBaseUrl`: `https://payment-reconciliation-beta-api.onrender.com/api/v1`
    - `supabaseUrl`: `https://okkbcwlxpqlkbqrzzeak.supabase.co`
    - `supabasePublishableKey`: Public browser key (safe to distribute).
- **Existing Workflows**:
  - [.github/workflows/web-ci.yml](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/.github/workflows/web-ci.yml) validates visual compliance, linting, typechecks, unit tests, and production build on pull requests and pushes.
  - [.github/workflows/firebase-hosting-merge.yml](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/.github/workflows/firebase-hosting-merge.yml) executes continuous deployment to the Firebase Hosting live channel (`qadra`) on every push to `main` using repository secret `FIREBASE_SERVICE_ACCOUNT_PAYMENT_RECONCILIATION_BETA_PE`.
- **Real Build & Deploy Commands**:
  ```bash
  # 1. Build production bundle
  pnpm run build:web

  # 2. Deploy to Firebase Hosting (manual fallback CLI session)
  firebase deploy --only hosting:qadra
  ```
- **Health & Readiness Verification**:
  - URL: `https://qadra.web.app` or `https://payment-reconciliation-beta-pe.web.app`.
  - Check service worker registration: `GET /ngsw.json`.
  - Check PWA manifest: `GET /manifest.webmanifest`.

---

### 3.2 Backend / API (Render Web Service)
- **Live Endpoint**: `https://payment-reconciliation-beta-api.onrender.com`
- **Tracked Repository & Branch**: `WILLIAMMDN/payment-reconciliation-platform` on branch `main`.
- **Runtime Configuration**:
  - Docker runtime based on Python 3.13.
  - Startup runs Alembic migrations (`alembic --config apps/api/alembic.ini upgrade head`) followed by Uvicorn process factory `recon_api.bootstrap.app_factory:create_app`.
  - **Alembic HEAD**: `0018_reconciliation_anomaly_resolutions` (adds `reconciliation_anomaly_resolutions` audit table, append-only triggers, and human explanation endpoint `POST /api/v1/shifts/{shift_id}/anomalies/{anomaly_id}/resolve`).
  - Outbox dispatcher runs beside the API in beta mode; local Tesseract OCR has been retired from Render per ADR-012/ADR-013. Edge OCR runs via Supabase Functions (`receipt-ocr`).
- **Probes**:
  - **Liveness Probe**: `GET /health`
    - Returns `200 OK` with payload `{"status": "alive"}` without querying the database.
  - **Readiness Probe**: `GET /ready`
    - Executes `database.ping()`.
    - Returns `200 OK` with payload `{"status": "ready", "database": "available"}` when PostgreSQL is responsive.
    - Returns `503 Service Unavailable` with payload `{"status": "not_ready", "database": "unavailable"}` if PostgreSQL fails.
- **Verification Command**:
  ```bash
  curl -s -f https://payment-reconciliation-beta-api.onrender.com/health
  curl -s -f https://payment-reconciliation-beta-api.onrender.com/ready
  ```

---

### 3.3 Supabase (Auth, PostgreSQL, Storage & Functions)
- **Project Ref**: `okkbcwlxpqlkbqrzzeak`
- **Project URL**: `https://okkbcwlxpqlkbqrzzeak.supabase.co`
- **Storage Buckets**:
  - `payment-evidence`: Private financial receipts bucket (10 MiB, strict cryptographic verification; never mixed with personal avatars).
  - `avatars`: **Private user avatar bucket** (5 MiB, JPEG/PNG/WebP, single-depth user folder isolation `<AUTH_USER_ID>/<filename>`).
- **Storage Policies & RLS**:
  - Enforced on `storage.objects` for `bucket_id = 'avatars'`.
  - Authenticated user can SELECT, INSERT, UPDATE, DELETE only within their own folder:
    `(storage.foldername(name))[1] = auth.uid()::text`.
  - Strict path traversal mitigation: `name NOT LIKE '%..%'` and `array_length(storage.foldername(name), 1) = 1`.
  - Public access is disabled (`storage.buckets.public = false`).
- **Applying Migrations**:
  - Migration script: [20260916150000_user_profile_avatars.sql](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/infra/supabase/migrations/20260916150000_user_profile_avatars.sql).
  - **Method 1 (Supabase CLI)**:
    ```bash
    # Link project if not already linked:
    npx supabase link --project-ref okkbcwlxpqlkbqrzzeak --workdir infra
    
    # Push pending migrations:
    npx supabase db push --workdir infra
    ```
  - **Method 2 (Supabase SQL Editor / Direct DB connection)**:
    - Execute the contents of `20260916150000_user_profile_avatars.sql` directly into the SQL Editor of project `okkbcwlxpqlkbqrzzeak`.
- **Edge Functions**:
  - Configured in [infra/supabase/config.toml](file:///home/wiliam/.gemini/antigravity/worktrees/payment-reconciliation-platform-ag/supabase_avatar_storage_infra/infra/supabase/config.toml).
  - Deploy command:
    ```bash
    npx supabase functions deploy receipt-ocr --project-ref okkbcwlxpqlkbqrzzeak --workdir infra
    ```
- **Verification Commands**:
  ```sql
  -- Verify bucket configuration
  SELECT id, name, public, file_size_limit, allowed_mime_types 
  FROM storage.buckets 
  WHERE id = 'avatars';

  -- Verify RLS policies
  SELECT policyname, cmd, roles 
  FROM pg_policies 
  WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'avatars_%';
  ```

---

## 4. Frontend Integration Contract (For `feat/user-profile-settings`)

> [!IMPORTANT]
> Because the `avatars` bucket is strictly **private** (`public: false`), calling `bucket.getPublicUrl(...)` will generate URLs that return HTTP 400/403 errors when accessed by the browser.
>
> The Web frontend MUST generate signed URLs for avatar display:
> ```typescript
> // Upload avatar (within the user's folder)
> const objectPath = `${currentUser.id}/avatar.${extension}`; // or `${currentUser.id}/avatar`
> const { error: uploadError } = await bucket.upload(objectPath, file, {
>   cacheControl: '3600',
>   contentType: file.type,
>   upsert: true,
> });
>
> // Generate private signed URL for display (e.g. 1 hour or 24 hour TTL)
> const { data, error: signError } = await bucket.createSignedUrl(objectPath, 3600);
> const displayUrl = data?.signedUrl;
> ```
