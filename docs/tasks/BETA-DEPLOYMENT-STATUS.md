# Verified beta deployment state

Historical snapshot. ADR-012 supersedes the OCR runtime described below; that change
does not itself deploy or mutate the environment recorded here.

- Render API URL: `https://payment-reconciliation-beta-api.onrender.com`
- Render deploy is live.
- Alembic database revision: `0012_reconciliation_anomalies`.
- Supabase bucket `payment-evidence`: private, 10 MiB limit, JPEG/PNG/WebP only.
- Render outbox dispatcher: running.
- Render OCR consumer: running.
- Tesseract spa+eng: installed in beta image.
- Firebase project: `payment-reconciliation-beta-pe`.

Remaining release step: build Angular with the real public Supabase browser configuration and deploy Firebase Hosting from the already authenticated local Firebase CLI session.
