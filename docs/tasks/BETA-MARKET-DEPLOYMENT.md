# Beta market deployment

This branch deploys the market-validation runtime without changing the product's visual direction.

- Angular/PWA: Firebase Hosting (`payment-reconciliation-beta-pe`)
- API + OCR: Render Free (`payment-reconciliation-beta-api`)
- PostgreSQL/Auth/Storage: Supabase project `okkbcwlxpqlkbqrzzeak`
- Queue: Render Key Value Free (`payment-reconciliation-beta-redis`)

Runtime invariants remain unchanged: OCR is evidence only, financial commands remain idempotent, and FastAPI stays authoritative for tenant/RBAC/financial operations.

Verified during beta bootstrap:
- Alembic reached `0012_reconciliation_anomalies`.
- `payment-evidence` exists as a private 10 MiB image-only bucket.
- API, outbox dispatcher, and OCR consumer start in the same Render service for the beta only.

Production hardening after market validation must split workers, rotate bootstrap credentials, and replace beta-only process co-location.
