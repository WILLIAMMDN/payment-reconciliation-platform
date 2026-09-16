# Qadra Capture V2 — Canonical Implementation Specification

Status: implementation contract for the next product slice.
Base production commit: `dc52b3b59f5976f57d7650690df4d29c2af435fa`.
Figma source of truth: `https://www.figma.com/design/XRdI5J4Z6R5N7jkQmIMoCO`.
Relevant Figma pages: `09 — Product Flow · Onboarding & Capture` and `10 — Flow Screens · Mobile`.

## 1. Product statement

Qadra must support two coherent ways of operating without becoming two different products:

1. `FULL`: the business uses Qadra to register sales, payments, evidence, cash operation and closing.
2. `DIGITAL_ONLY`: the business already has another POS/ERP/web system and uses Qadra only to capture, preserve, control and reconcile digital payments such as Yape and Plin.

Both modes MUST reuse the same digital-payment capture engine. The customer is never an actor in Qadra. The actors are authenticated business owners, administrators and workers.

## 2. Existing invariants that remain authoritative

- Account = person.
- Business = company/business tenant.
- Membership = relation between person and business.
- Business authority comes from Membership role: `OWNER`, `ADMIN`, `WORKER`.
- `operating_mode` (`SOLO` / `TEAM`) is a product-experience choice, never an authorization source.
- New Business creation atomically creates the creator's OWNER Membership.
- `SOLO` never requires an artificial WORKER account.
- `TEAM` members enter through invitations and their own authentication accounts.
- OWNER remains protected; memberships are not hard-deleted as the normal lifecycle.- Financial facts do not receive generic destructive CRUD. Corrections use explicit auditable lifecycle semantics.
- Cash, digital payments and transfers remain distinct financial media; Yape/Plin MUST NOT inflate physical cash expected in the drawer.
- A screenshot/evidence can be validated as evidence, but MUST NOT be labelled bank-confirmed without an authoritative financial source.
- Multi-tenant isolation, RBAC and idempotency remain mandatory.

## 3. Entry and bootstrap flow

Public entry supports sign in, sign up, account recovery and invitation acceptance.
After authentication, Qadra resolves business context before enabling operational modules:

- 0 businesses -> owner onboarding / create business.
- 1 business -> select it directly.
- more than 1 business -> selector, preferring the last still-valid context when safe.

Invitation acceptance is a separate path. An invited person MUST NOT be routed through owner onboarding or asked to choose SOLO/TEAM, OWNER/WORKER or the business workflow mode.
The authenticated email must match the invitation semantics already enforced by the team module.
Business switching must invalidate and reload tenant-scoped state including permissions, branding, subscription, workflow mode, capture queues/views and operational summaries.

## 4. Owner onboarding

For a person with 0 businesses, the canonical sequence is:

`Create account -> configure business -> SOLO/TEAM -> workflow mode -> minimum business data -> ready`.

`SOLO/TEAM` answers “how do you work today?”.
A second independent preference answers “how will you use Qadra?”.
Canonical new field name: `workflow_mode`.
Canonical values: `FULL` and `DIGITAL_ONLY`.
`workflow_mode` is a product boundary, not a role or plan entitlement. It never grants permissions
or bypasses RBAC; `DIGITAL_ONLY` removes Sale and physical-cash capabilities that do not belong to
that workflow. The onboarding critical path must remain short. Team invitations, branding and
subscription details can be completed after the business is usable.
If the architecture already has a safe concept for a default principal branch/register, reuse it; do not create hidden financial semantics merely to reduce clicks.

## 5. Unified digital capture — user experience

The happy path for Yape/Plin is intentionally minimal:

`tap scan -> camera opens -> point at receipt on customer's phone -> capture -> local OCR -> show amount/result -> operator continues`.

The customer never scans a Qadra QR, creates an account, uploads a file or interacts with Qadra.
The operator may enter the scanner from:

- a Qadra sale after choosing Yape/Plin, or
- the DIGITAL_ONLY home / digital payments area without creating a Qadra Sale.

There must be one reusable capture engine, not two implementations.
The camera should open directly, avoid intermediate forms, and support a continuous-work rhythm.
On the happy path, remote upload/server processing MUST NOT block the operator from moving on.
If local extraction is uncertain, Qadra may require review, but the evidence must remain durably preserved.

## 6. Local-first and background synchronization

The frontend owns a durable local queue for pending digital captures/evidence.
The local-first sequence is:

1. capture the original image;
2. durably persist the local item before navigation can lose it;
3. run/reuse local OCR;
4. normalize immediately available fields such as amount, operation code, occurred time and recipient;
5. create a stable client capture/idempotency identifier;
6. show the operator the immediate result;
7. enqueue server synchronization;
8. upload/finalize evidence and server-side validation in the background.Offline or poor connectivity MUST NOT lose the evidence. A queued item remains visible with a non-alarming pending state and retries automatically when connectivity returns, with a foreground retry fallback where browser Background Sync is unavailable.
Retries MUST be idempotent and MUST NOT create duplicate financial facts.
The local queue must be tenant-aware and must never sync an item under the wrong active business after a business switch.

## 7. Domain relationship to Sale

The implementation must remove the product requirement that every digital payment be preceded by a Qadra Sale.
This does NOT automatically mean making every existing foreign key nullable without analysis.
The backend owner must audit the current Payment/Sale/Evidence aggregate and choose the safest evolution that preserves existing invariants.
Acceptable architectural outcomes include a standalone digital-payment declaration that can optionally link to a Sale, or a dedicated capture aggregate that finalizes into the existing payment model.

The user-visible/domain capabilities must support these origins:

- Qadra Sale + digital payment + evidence.
- Standalone quick digital capture + evidence.
- Future external-system reference without implementing a billing/POS integration now.

Where an origin/source field is needed, use semantic values equivalent to `QADRA_SALE`, `QUICK_CAPTURE`, and reserved future `EXTERNAL_SYSTEM`.
A `sale_id` or equivalent association is optional only where the chosen domain model explicitly permits standalone digital capture. Cash-payment invariants must not be weakened by this change.

## 8. Server-side evidence and status semantics

Reuse the existing evidence storage, OCR, extraction and duplicate-detection architecture wherever possible.
Do not create a second storage bucket/pipeline without a demonstrated architectural reason.
Evidence originals remain stored securely, tenant-scoped, with MIME/content validation and stable hash semantics.
The system should preserve enough metadata for traceability: actor, business, branch/register context when available, capture time, upload/finalization time, provider, normalized OCR/extraction, original evidence and review history.

User-visible states must distinguish at least:
- captured/registered;
- pending synchronization or evidence upload;
- processing;
- evidence validated;
- needs review;
- possible duplicate.

Never use a label equivalent to `BANK_CONFIRMED` unless backed by an authoritative provider/bank source.## 9. Daily operation by workflow mode

### FULL

The existing sale/cash workflow remains available.
Mobile primary experience continues to expose sale creation, payments, cash and management according to permission.
When Yape/Plin is selected for a Sale, the new shared capture engine is invoked directly instead of a slower evidence form sequence.
Existing Sale/payment history must remain compatible.

### DIGITAL_ONLY

The primary home is oriented to digital collections:
- today total;
- Yape/Plin subtotals and counts;
- prominent `Escanear Yape / Plin` action;
- latest captures;
- visible but quiet pending-sync indicator;
- review/duplicate exceptions only when attention is required.

A DIGITAL_ONLY business MUST NOT be forced to create a Qadra Sale or operate a physical cash shift merely to preserve Yape/Plin evidence.
If branch/register/shift associations are optional in this path, the backend must define that explicitly instead of silently fabricating cash facts.

## 10. Reconciliation and closing

Reconciliation is the product core.
Reports/closing must keep separate totals for physical cash and digital funds.
The business owner must be able to explain a digital total by drilling into the underlying operations and their evidence.
Daily/monthly views should be able to expose counts and totals by provider plus exception counts such as pending review and possible duplicate.
Standalone quick captures that are accepted financial declarations must participate in digital reconciliation consistently with Sale-linked digital payments.
Existing closing/cash invariants must remain intact.

## 11. Permissions

Existing permissions remain the baseline.
OWNER, ADMIN and WORKER may capture digital payments only where the existing operational policy allows `create_digital_payment` and `create_payment_evidence`.
Management of business workflow mode remains a business settings/management permission, never a worker self-service authorization switch.
Workers can review the operational evidence they need according to current policy, while sensitive financial audit remains management-only.
Effective permissions are the intersection of role permissions and workflow capabilities.
`DIGITAL_ONLY` denies Sale, cash Payment, Register, Shift, cash-movement, physical-close and
physical-reconciliation capabilities at the API boundary. No workflow mode may bypass tenant
membership or permission guards.## 12. Shared implementation contract between agents

To allow parallel work, all agents must coordinate against these stable concepts even if the backend chooses a safer internal aggregate:

- Business exposes `workflow_mode: FULL | DIGITAL_ONLY` in the authenticated/current-business context.
- Existing `operating_mode: SOLO | TEAM` remains separate.
- Frontend scanner route contract is `/payments/capture`.
- The capture feature accepts optional Sale context and otherwise operates standalone.
- Each client capture has a stable UUID-like `client_capture_id` used for idempotent retry.
- Amounts are decimal strings end-to-end; never JavaScript/Python float for money.
- Capture/evidence status must be representable without claiming bank confirmation.
- The backend must expose enough data for a digital-capture history/detail view and provider/day/month summaries.

The backend agent owns the final HTTP DTO names and documents them before finishing. The frontend agent may build an adapter around the above contract and must keep transport concerns behind typed services so small DTO differences can be reconciled during integration.

## 13. PWA and deployment safety

Do not regress the production cache hardening introduced after the September 15 deployment incident.
Do not restore SPA rewrites that return `index.html` for missing JavaScript chunks.
Do not build production with empty Supabase/API configuration.
Do not modify Firebase/NGSW cache policy casually while implementing capture/offline behavior.
Any service-worker change requires explicit tests for upgrade behavior and stale-chunk safety.

The offline capture queue is application data durability, not an excuse to cache API responses containing financial facts indefinitely.
Do not store authorization tokens or cross-tenant financial state in unsafe caches.

## 14. Testing requirements

Backend coverage must include tenant isolation, RBAC, idempotent retry, standalone capture, Sale-linked capture, evidence lifecycle, duplicate behavior, decimal money, workflow mode persistence, current-business projection and reconciliation inclusion.
Frontend coverage must include local-first persistence, queue retry, no duplicate submit, business switch isolation, offline recovery, OCR success/failure, happy-path fast capture, review path, Sale-linked invocation and standalone invocation.
Onboarding coverage must include 0/1/N businesses, SOLO/TEAM independence, FULL/DIGITAL_ONLY independence, invitation bypass, returnUrl behavior and permission-aware navigation.

Run the repository's real typecheck/lint/unit/build commands. Do not claim DB integration tests passed when PostgreSQL is unavailable.
Do not deploy from feature worktrees.

## 15. Integration policy

All feature branches start from this exact specification commit.
Only the backend/domain agent may create Alembic migrations for this slice, beginning after production head `0016_plan_subscriptions`.
Frontend agents must not invent parallel DB migrations or duplicate backend models.
Root routing/shell/navigation ownership belongs to the onboarding/experience agent; the capture-engine agent exposes feature routes/components/services but avoids root-shell conflicts.

Final integration order is backend/domain -> capture client -> onboarding/experience.
The orchestrator performs semantic conflict resolution, full tests, migration-head verification and production deployment after a green review unless a real safety blocker is found.
## 16. Sales vs Payments information architecture

Qadra MUST preserve Sale and Payment as distinct business concepts, but the UI must no longer present `Ventas` and `Pagos` as near-duplicate ledgers.

`Ventas` answers: what commercial transaction did the business register? Its primary information is sale identifier, total, responsible actor, commercial reference/note, sale lifecycle and compact payment/collection status. Payment method may appear as a badge/filter when useful, but the screen is not an evidence/reconciliation ledger.

`Pagos` / `Cobros` answers: how did money enter or become declared, what evidence supports it, and how does it reconcile? Its primary information is amount, digital provider/method, origin (`QADRA_SALE`, `QUICK_CAPTURE`, future `EXTERNAL_SYSTEM`), optional related Sale, operation/reference, evidence state, duplicate/review/sync status and reconciliation meaning.

In `FULL` mode both concepts remain accessible because they answer different questions. The navigation and page copy must make that distinction obvious; do not keep two visually identical tables with renamed columns.

In `DIGITAL_ONLY` mode, `Ventas` is not a primary navigation destination because Qadra is not the merchant's sale system. The primary financial surface is `Cobros digitales` plus the prominent shared capture action.

A standalone quick digital capture MUST appear in Payments/Cobros even when no Qadra Sale exists. A Sale-linked payment may link back to its Sale. UI queries and backend projections should support this distinction without fabricating Sale records.

Do not merge Sale and Payment into one domain entity merely to simplify navigation. The solution is clearer information architecture and purpose-specific projections, not destroying the accounting/commercial distinction.
