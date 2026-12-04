# Qadra presentation runbook

Use a local development business for the interactive financial walkthrough. The
public beta uses real authentication and infrastructure, so verify it separately
before choosing it as the presentation environment.

## Start the local application

From the repository root in PowerShell:

```powershell
docker compose up -d postgres redis minio
uv run --package recon-api alembic -c apps/api/alembic.ini upgrade head
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-api
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 start-web
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 status
```

Open `http://localhost:4200/dashboard`. The development build uses its configured
local identity; a clean database starts at business onboarding. Check
`http://127.0.0.1:8000/ready` for `"database":"available"` before presenting.
The dev console keeps process logs in the ignored `.qadra-dev/` directory.

## Walkthrough

1. **Inicio:** explain the separate sales, physical cash, and recorded digital
   payment totals. An empty dashboard is valid before the first transaction.
2. **Caja:** open a shift with an opening amount actually declared for the demo.
   This enables the sale and cash controls.
3. **Nueva venta:** record a sample sale in the local demo business, then show
   the sale in **Ventas** and its payment in **Pagos**.
4. **Comprobante digital:** use **Escanear cobro digital** to demonstrate evidence
   capture and human review if the local storage/OCR setup is available. Explain
   that OCR analysis does not confirm bank funds.
5. **Caja y cierre:** show the expected physical cash and the close flow. Use
   an actual count for the demo; the API computes any difference.
6. **Ventas POS:** show the external POS connection/import flow. **Reportes**
   currently links to operational views and clearly labels historical reports
   as upcoming.

Use only a dedicated local demo business for sample financial records. The
product keeps those records and their audits; it does not silently erase them
after the presentation.

## Preflight checks

```powershell
pnpm check
uv run --package recon-api pytest apps/api/tests -m "not integration" -q
$env:RUN_DATABASE_INTEGRATION_TESTS = '1'
uv run --package recon-api pytest apps/api/tests/integration -m integration -q
Remove-Item Env:RUN_DATABASE_INTEGRATION_TESTS
powershell -ExecutionPolicy Bypass -File tools/dev/qadra-dev.ps1 smoke-live
```

The public smoke checks web hosting, API health/readiness, route protection,
and the Supabase gateway without creating financial records. Its requests have
timeouts so an unavailable provider produces a result instead of hanging.
Do not rely on the public beta for the presentation unless all checks pass and
a real test account can complete the intended authenticated flow.
