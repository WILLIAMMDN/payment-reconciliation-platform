# UX-001 — Market-ready operational dashboard

## Objective
Raise the existing Angular dashboard and reusable UI feedback states to a market-ready beta standard without changing product/domain semantics.

## Canonical references
- `docs/design/UI-RULES.md`
- `docs/design/SCREEN-MAP.md`
- `docs/product/MVP.md`
- `docs/engineering/CODE-QUALITY.md`

## Product direction
Friendly Precision: financial, clear, approachable, not generic. NG-ZORRO + existing design tokens/wrappers are authoritative. Mobile-primary for SOLO/OWNER and TEAM/WORKER daily operation.

## Required outcomes
- Improve hierarchy, spacing, legibility, action clarity and responsive behavior on `/dashboard`.
- Make loading, empty, unavailable and error states intentional and accessible.
- Remove misleading placeholder-like presentation; never invent financial metrics or reconciliation facts.
- Reuse/extract shared UI only where it clearly reduces duplication.
- Keep keyboard/focus/accessibility behavior strong and touch targets practical.
- Add/update focused tests and run visual/lint/typecheck/test/build gates relevant to touched code.
## Allowed scope
- `apps/web/src/app/features/dashboard/**`
- `apps/web/src/app/shared/ui/**` when justified by dashboard reuse
- focused tests for touched UI
- `docs/design/**` only for necessary implementation clarification

## Out of scope
- authentication and session code
- shell/navigation files
- backend and domain rules
- financial calculations and database schema
- deployment configuration

## Completion
Finish with a coherent implementation, relevant checks, one Conventional Commit on the current feature branch, and a concise report. Do not integrate into the primary branch.