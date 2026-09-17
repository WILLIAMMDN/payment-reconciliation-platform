# Beta deployment state — historical snapshot

The observations below describe an earlier verified deployment and are not current-state claims:

- Render API URL: `https://payment-reconciliation-beta-api.onrender.com`.
- The database was observed at `0012_reconciliation_anomalies`.
- `payment-evidence` was private with the documented image allowlist and 10 MiB limit.
- Render ran the outbox dispatcher and the now-retired Tesseract OCR consumer.
- Firebase project: `payment-reconciliation-beta-pe`.

Current repository state supersedes that runtime shape: Alembic has one head at
`0019_review_extraction_binding`; the container runs migrations before API/dispatcher startup;
OCR uses the Supabase `receipt-ocr` Edge Function and OCR.space; and
`.github/workflows/firebase-hosting-merge.yml` automates Firebase Hosting deployment after a push
to `main`. None of those repository facts proves that the corresponding live rollout or GitHub
secret has been verified.
