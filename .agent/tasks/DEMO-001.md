# DEMO-001 — Presentation readiness

## Objective

Make the existing Qadra beta reliable for a product presentation by checking the
current routes, automated gates, local startup, and live health; fix concrete
blockers found during that verification. Present the Qadra local demo as the
sales, payments, reconciliation, and cash workflow for Grabados en Metal H&G.

## Canonical references

- `docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `docs/engineering/GIT-WORKFLOW.md`
- `docs/engineering/CODE-QUALITY.md`
- `docs/design/SCREEN-MAP.md`
- `docs/domain/FINANCIAL-INVARIANTS.md`
- `C:/Users/MEDINA/Desktop/1_PROYECTOS_DEV/HYG.Grabados/README.md` (company name
  and scope of the separate H&G operations application)

## Allowed scope

- Focused fixes in `apps/web` for broken presentation journeys and their tests.
- Local development and smoke tooling under `tools/dev` and relevant engineering docs.
- The deterministic local business seed in
  `apps/api/src/recon_api/modules/businesses/infrastructure/seed.py` and its
  focused verification. Update only the identified local demo tenant's
  non-financial identity and remove its fictitious address.
- Read-only validation of the live beta and local API, web, and dependencies.

## Stop condition

Stop after the H&G identity is visible in the local Qadra demo, relevant checks
and smoke tests pass, or an external dependency blocks them. Report exact
results and limitations. Do not modify financial semantics or seed financial
records into the live beta. Do not merge or deploy without a reviewable PR.
