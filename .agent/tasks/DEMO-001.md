# DEMO-001 — Presentation readiness

## Objective

Make the existing Qadra beta reliable for a product presentation by checking the
current routes, automated gates, local startup, and live health; fix concrete
blockers found during that verification.

## Canonical references

- `docs/engineering/REPOSITORY-ARCHITECTURE.md`
- `docs/engineering/GIT-WORKFLOW.md`
- `docs/engineering/CODE-QUALITY.md`
- `docs/design/SCREEN-MAP.md`
- `docs/domain/FINANCIAL-INVARIANTS.md`

## Allowed scope

- Focused fixes in `apps/web` for broken presentation journeys and their tests.
- Local development and smoke tooling under `tools/dev` and relevant engineering docs.
- Read-only validation of the live beta and local API, web, and dependencies.

## Stop condition

Stop after relevant checks and smoke tests pass or an external dependency blocks
them. Report exact results and limitations. Do not modify financial semantics or
seed financial records into the live beta. Do not merge or deploy without a
reviewable PR.
