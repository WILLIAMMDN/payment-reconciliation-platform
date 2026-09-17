# Beta market deployment topology

This document describes the repository's intended beta topology. It does not assert that the
current commit, migration, Edge Function, secret, or hosting artifact is live.

- Angular/PWA: Firebase Hosting (`payment-reconciliation-beta-pe`), deployed from `main` by
  `.github/workflows/firebase-hosting-merge.yml` when its service-account secret is configured.
- API + generic outbox dispatcher: Render (`payment-reconciliation-beta-api`).
- PostgreSQL/Auth/Storage: Supabase project `okkbcwlxpqlkbqrzzeak`.
- Online OCR: Supabase `receipt-ocr` Edge Function -> OCR.space engine 2.
- Queue transport: Render Key Value (`payment-reconciliation-beta-redis`).

Runtime invariants remain unchanged: OCR is evidence only, financial commands remain idempotent, and FastAPI stays authoritative for tenant/RBAC/financial operations.

Historical beta-bootstrap observations:
- Alembic reached `0012_reconciliation_anomalies`.
- `payment-evidence` exists as a private 10 MiB image-only bucket.
- API, outbox dispatcher, and the retired OCR consumer once started in the same Render service.

Current repository release behavior:

- The sole Alembic head is `0019_review_extraction_binding`; the container upgrades to head before
  starting API or outbox processing.
- The Render image runs as a non-root UID and does not install or execute Tesseract. Historical
  extraction rows remain readable; online OCR is external to Render.
- API liveness and database readiness remain `/health` and `/ready`.

Production hardening after market validation should split the outbox dispatcher from the web
service, verify/rotate bootstrap credentials, and replace beta-only process co-location.
