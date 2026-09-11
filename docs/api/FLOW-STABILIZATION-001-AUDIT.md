# FLOW-STABILIZATION-001-API — Backend Journey Contract Audit

Audit base: `11ef11acdaf62e16333cba904e2675a0f37f8f89`.

The matrix records the repaired runtime contract. Tests use FastAPI's HTTP boundary
against migrated PostgreSQL. Evidence ingestion additionally uses real MinIO, and the
worker suite uses PostgreSQL, Redis, MinIO, and Tesseract where applicable.

## Journey contract matrix

| Journey | Endpoint | Permission | Tenant boundary | Idempotency | Expected | Actual | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bootstrap: list 0/1/2 Businesses | `GET /api/v1/businesses` | authenticated identity | Membership join only | N/A | `200` | `200` | OK |
| Bootstrap: create Business + OWNER | `POST /api/v1/businesses` | authenticated identity | Actor-scoped before Business exists | Required | `201`; conflict `409` | `201`; conflict `409` | OK |
| Bootstrap: switch context | `GET /api/v1/businesses/current` | membership | Missing membership `403` | N/A | `200` / `403` | `200` / `403` | OK |
| Configure Branch | `POST /api/v1/branches` | `create_branch` | Cross-tenant target `404` | N/A | `201` | `201` | OK |
| Configure Register | `POST /api/v1/registers` | `create_register` | Cross-tenant Branch `404` | N/A | `201` | `201` | OK |
| Open Shift | `POST /api/v1/shifts/open` | `open_shift` | Cross-tenant Register `404` | Not part of frozen critical list | `201`; invalid state `409` | `201`; invalid state `409` | OK |
| Read current Shift | `GET /api/v1/shifts/current` | `view_shift` | Active Business predicate | N/A | `200` / `404` | `200` / `404` | OK |
| Read Shift | `GET /api/v1/shifts/{shift_id}` | `view_shift` | Cross-tenant Shift `404` | N/A | `200` / `404` | `200` / `404` | OK |
| Create Sale | `POST /api/v1/sales` | `create_sale` | Cross-tenant operational references `404` | Required | `201`; conflict `409` | `201`; conflict `409` | OK |
| Sale history | `GET /api/v1/sales` | `view_sale` | Business predicate | N/A | `200` bounded list | `200` bounded list | Repaired: endpoint was absent |
| Sale detail | `GET /api/v1/sales/{sale_id}` | `view_sale` | Cross-tenant Sale `404` | N/A | OWNER/ADMIN/WORKER `200` | OWNER/ADMIN/WORKER `200` | Repaired: WORKER was `403` |
| Sale Payments | `GET /api/v1/sales/{sale_id}/payments` | `view_payment` | Sale and allocation constrained by Business | N/A | `200` | `200` | Repaired: endpoint was absent |
| Record Payment | `POST /api/v1/payments` | method-specific create capability | Cross-tenant Sale `404` | Required | `201`; conflict `409` | `201`; conflict `409` | OK |
| Payment history | `GET /api/v1/payments` | `view_payment` | Payment and allocation constrained by Business | N/A | `200` bounded list | `200` bounded list | Repaired: endpoint was absent |
| Payment detail | `GET /api/v1/payments/{payment_id}` | `view_payment` | Cross-tenant Payment `404` | N/A | OWNER/ADMIN/WORKER `200` | OWNER/ADMIN/WORKER `200` | Repaired: capability is now explicit |
| Evidence list | `GET /api/v1/payments/{payment_id}/evidence` | `view_payment` | Payment and Evidence constrained by Business | N/A | `200`; cross-tenant `404` | `200`; cross-tenant `404` | Repaired: capability is now explicit |
| Extraction | `GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/extraction` | `view_payment` | Payment and Evidence constrained by Business | N/A | `200`; cross-tenant `404` | `200`; cross-tenant `404` | Repaired: capability is now explicit |
| Review history | `GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/reviews` | `review_payment_evidence` | Payment, Evidence, reviews constrained by Business | N/A | `200`; cross-tenant `404` | `200`; cross-tenant `404` | OK |
| Duplicate candidates | `GET /api/v1/payments/{payment_id}/duplicate-candidates` | `view_payment` | Candidate pair constrained by Business | N/A | `200`; cross-tenant `404` | `200`; cross-tenant `404` | Repaired: capability is now explicit |
| Cash position | `GET /api/v1/shifts/{shift_id}/cash-position` | `view_shift` | Cross-tenant Shift `404` | N/A | `200` | `200` | OK |
| Close own Shift | `POST /api/v1/shifts/{shift_id}/close` | `declare_observed_cash` + `close_shift` | Cross-tenant Shift `404` | Required | `201`; invalid state `409` | `201`; invalid state `409` | OK |
| Reconcile Shift | `POST /api/v1/shifts/{shift_id}/reconciliation` | `view_shift` | Cross-tenant Shift `404` | Required | `201`; conflict `409` | `201`; conflict `409` | OK |
| Latest reconciliation | `GET /api/v1/shifts/{shift_id}/reconciliation/latest` | `view_shift` | Cross-tenant Shift/run `404` | N/A | `200` / `404` | `200` / `404` | OK |
| Current anomalies | `GET /api/v1/shifts/{shift_id}/anomalies` | `view_shift` | Cross-tenant Shift/run `404` | N/A | `200` / `404` | `200` / `404` | OK |

For every permission-protected row, an authenticated user without membership in the
selected Business receives `403 business_access_denied`. An actor with membership but
without a required capability receives `403 permission_denied`. Resource lookup occurs
after context validation and always includes `business_id` in the predicate.

## Authorization decisions

`view_sale` and `view_payment` are canonical operational capabilities granted to OWNER,
ADMIN, and WORKER. They are intentionally separate from `view_financial_audit`.
Operational Sale/Payment responses contain immutable transaction facts and safe evidence
status/results; they never expose audit-event before/after snapshots, storage credentials,
raw OCR text, or financial-source confirmation.

The Sale detail defect was caused by requiring `view_financial_audit`. Reusing
`view_shift` would couple unrelated resources, while an unqualified `BusinessContext`
read would leave the capability invisible to clients. Dedicated capabilities preserve
least privilege and provide one canonical backend/UX policy vocabulary.

## Read sufficiency

- `SaleRead` already contains the immutable operational Sale facts required by detail.
- `GET /sales/{sale_id}/payments` exposes the existing allocation relationship and
  canonical `PaymentRead`; no new state or speculative field was introduced.
- Sale and Payment history are bounded (`limit <= 100`) and newest-first. `offset`
  allows older records to be requested without an unbounded query.
- Payment detail, evidence, extraction, review history, and duplicate candidates are
  independently readable through tenant-safe endpoints.

## Financial integrity and retry audit

| Critical mutation | Same key/same payload | Same key/changed payload | Concurrent same key | Atomic audit/outbox |
| --- | --- | --- | --- | --- |
| Create Business | replay | `409` | one Business/OWNER | Yes |
| Create Sale | replay | `409` | serialized | Yes |
| Record Payment + allocation | replay | `409` | serialized | Yes |
| Finalize Evidence | replay | `409` | serialized | Yes |
| Human Review | replay | `409` | serialized revision | Yes |
| Cash Close | replay | `409` | one close snapshot | Yes |
| Reconciliation | replay | `409` | one response per key | Yes |

Money remains `Decimal`/PostgreSQL `NUMERIC` and is serialized as exact strings. Cash
Payment creates its full allocation atomically and contributes once to cash position.
Digital Payment remains `RECORDED` and never contributes to the physical drawer.
Evidence/extraction/review never imply authoritative funds confirmation.

## Worker audit

The existing OCR worker contract is covered by real integration tests for outbox
delivery, consumer-group redelivery, pending-message reclaim, terminal-only ACK,
idempotent extraction persistence, MinIO SHA validation, Tesseract normalization, and
read API visibility. No reproducible worker defect required a code change.

## Frontend handoff

At the audited base, `HttpSalesRepository.getSales()` and
`HttpPaymentsRepository.getPayments()` read only the in-memory session store. A reload
therefore loses history even though the backend now exposes `GET /sales` and
`GET /payments`. This audit intentionally does not modify `apps/web/**`; the frontend
workstream should bind those repositories to the bounded collection endpoints.

## Database

No migration is required. The repair uses existing Business predicates, indexes,
PaymentAllocation relationships, exact-money columns, and constraints.
