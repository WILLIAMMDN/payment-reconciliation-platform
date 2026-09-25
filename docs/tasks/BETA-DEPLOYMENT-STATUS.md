# Beta deployment state — historical snapshot

The observations below describe an earlier verified deployment and are not current-state claims:

- Render API URL: `https://payment-reconciliation-beta-api.onrender.com`.
- The database was observed at `0012_reconciliation_anomalies`.
- `payment-evidence` was private with the documented image allowlist and 10 MiB limit.
- Render ran the outbox dispatcher and the now-retired Tesseract OCR consumer.
- Firebase project: `payment-reconciliation-beta-pe`.

Current repository state supersedes that runtime shape: Alembic has one head at
`0023_external_pos_fk_indexes`; the container runs migrations before API/dispatcher startup; OCR
uses the Supabase `receipt-ocr` Edge Function and OCR.space; and
`.github/workflows/firebase-hosting-merge.yml` automates Firebase Hosting deployment after a push
to `main`. Issue #64 verified production on 2026-09-25: Render tracks `main` and serves backend
commit `41168bb`, Supabase is at `0023_external_pos_fk_indexes`, Firebase serves the current
`main@41168bb` build, and the non-destructive production smoke passed 10/10.
