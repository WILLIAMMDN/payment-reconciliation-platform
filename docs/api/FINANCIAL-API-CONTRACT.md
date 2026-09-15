# Financial API Contract — Vertical Slice 01

Status: Implemented contract, corrected by FLOW-STABILIZATION-001-API for operational
Sale and Payment reads, and extended by
[`CAPTURE-V2-API-CONTRACT.md`](CAPTURE-V2-API-CONTRACT.md). Capture V2 supersedes legacy
statements below that every Payment must have an allocation or that `source` is absent.

This document defines the HTTP boundary for FIN-001 and prepares the read and
close boundary for FIN-002. The implemented API remains documented separately
in [`openapi.yaml`](openapi.yaml). Domain invariants take precedence over any
example in this document.

## Contract states

- `FROZEN`: the HTTP choice is fixed for FIN-001/FIN-002 by the reviewed sources
  and this contract.
- `PROPOSED`: the resource is in scope, but an unresolved domain decision means
  the HTTP choice must be frozen by a follow-up contract before implementation.
- `DEFERRED`: intentionally unavailable in VS01.
- `IMPLEMENTED`: present in the FastAPI application and represented by runtime OpenAPI.

## Sources reviewed

- [`AGENTS.md`](../../AGENTS.md)
- [`REPOSITORY-ARCHITECTURE.md`](../engineering/REPOSITORY-ARCHITECTURE.md)
- [`GIT-WORKFLOW.md`](../engineering/GIT-WORKFLOW.md)
- [`CODE-QUALITY.md`](../engineering/CODE-QUALITY.md)
- [`FINANCIAL-INVARIANTS.md`](../domain/FINANCIAL-INVARIANTS.md)
- [`DOMAIN.md`](../domain/DOMAIN.md)
- [`PAYMENT-STATES.md`](../domain/PAYMENT-STATES.md)
- [`RECONCILIATION.md`](../domain/RECONCILIATION.md)
- [`SCHEMA.md`](../database/SCHEMA.md)
- [`CONVENTIONS.md`](../database/CONVENTIONS.md)
- [`MVP.md`](../product/MVP.md)
- [`VERTICAL-SLICE-01.md`](../roadmap/VERTICAL-SLICE-01.md)
- [`ADR-004-money.md`](../adr/ADR-004-money.md)
- [`ADR-005-outbox-idempotency.md`](../adr/ADR-005-outbox-idempotency.md)
- Implemented Business, Branch, Register, and Shift routers, schemas, domain
  errors, and integration tests under `apps/api/`
- [`openapi.yaml`](openapi.yaml) as it existed at base commit
  `55aa1ec183ddd8e8fdbe532846915facecbb50b0`

## Common HTTP boundary

All target paths use `/api/v1`. Requests are authenticated. `X-Business-Id` is
a selector for the active Business; the server derives the actor from the
authenticated identity and verifies membership and ownership. Request IDs never
prove tenancy or authorization.

Financial authorization requires the corresponding canonical permission frozen
by **AUTHZ-001** and documented in [PERMISSIONS.md](../security/PERMISSIONS.md)
(`create_sale`, `view_sale`, `create_cash_payment`, `view_payment`, `create_cash_movement`,
`reverse_cash_movement`, `declare_observed_cash`, `close_shift`,
`view_financial_audit`). This contract references the canonical matrix rather
than duplicating role assignments.

Unknown JSON properties are rejected. UUIDs are lowercase or uppercase textual
UUID representations accepted by the framework. Server timestamps are RFC 3339
UTC date-times. Server-derived fields (`business_id`, actor IDs, creation time,
close time) are never accepted from request bodies.

### Exact money

Every monetary value in JSON is a string matching:

```text
^[0-9]+\.[0-9]{2}$
```

Signed differences match:

```text
^-?[0-9]+\.[0-9]{2}$
```

Examples are `"150.50"` and, only for a signed difference, `"-5.00"`. JSON
numbers, grouping separators, currency symbols, commas, exponents, leading `+`,
and more or fewer than two fractional digits are invalid. Input is rejected,
never silently rounded.

Every request containing money also contains `currency`, a three-letter ISO
4217 uppercase string such as `"PEN"`. It must equal the Business, Shift, and
related financial-record currency. No conversion occurs.

### Idempotency

`Idempotency-Key` is required on create Sale, create cash Payment, create
CashMovement, reverse CashMovement, and close Shift. It is an opaque, non-empty
header value.

The key is unique by `(business_id, key)` across financial command types. The
canonical request hash includes command identity, target, validated payload,
and server-derived actor. Financial keys do not expire in MVP.

For `POST /api/v1/payments`, the canonical request consists of the command
identity, `sale_id` target, validated constant `CASH`, exact two-place `amount`,
uppercase `currency`, and server-derived actor. The derived Shift is verified
from the locked Sale rather than trusted as client input.

| Retry | Required behavior |
| --- | --- |
| Same Business, key, command, target, actor, and payload | Replay the stored HTTP status and body. Do not run the command again. |
| Same Business and key with a different command, target, actor, or payload | Return `409` with the proposed `idempotency_conflict` application code. Perform no mutation. |
| Concurrent identical requests | Serialize on the database uniqueness boundary; one mutation commits and every duplicate replays it. |

Pre-transaction validation or authorization failures are not replayable
successes. The idempotency record, domain mutation, audit event, and required
outbox event commit atomically.

## Endpoint matrix

| Endpoint | Method | State | Request | Response | Idempotency | Authorization | Implementation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/v1/sales` | POST | IMPLEMENTED | `SaleCreate` | `201 SaleRead` | REQUIRED | `create_sale` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `CreateSale` |
| `/api/v1/sales` | GET | IMPLEMENTED | `limit` (`1..100`, default `50`), `offset` (`>=0`, default `0`) | `200 SaleRead[]`, newest first | N/A | `view_sale` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `ListSales` |
| `/api/v1/sales/{sale_id}` | GET | IMPLEMENTED | `sale_id` path UUID | `200 SaleRead` | N/A | `view_sale` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `GetSale` |
| `/api/v1/sales/{sale_id}/payments` | GET | IMPLEMENTED | `sale_id` path UUID | `200 PaymentRead[]` | N/A | `view_payment` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `PaymentQueries.list_for_sale` |
| `/api/v1/payments` | POST | IMPLEMENTED | `PaymentCreate` | `201 PaymentRead` | REQUIRED | `create_cash_payment` or `create_digital_payment`, selected by method | `RecordPayment` |
| `/api/v1/payments/quick-capture` | POST | IMPLEMENTED | `QuickCapturePaymentCreate` | `201 PaymentRead` | REQUIRED | `create_digital_payment` | `RecordQuickCapturePayment` |
| `/api/v1/payments` | GET | IMPLEMENTED | `limit` (`1..100`, default `50`), `offset` (`>=0`, default `0`) | `200 PaymentRead[]`, newest first | N/A | `view_payment` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `PaymentQueries.list_payments` |
| `/api/v1/payments/digital-summary` | GET | IMPLEMENTED | offset-aware `period_start`, `period_end` (max 366 days) | `200 DigitalPaymentSummaryRead` | N/A | `view_payment` | `DigitalPaymentSummaryQueries` |
| `/api/v1/payments/{payment_id}` | GET | IMPLEMENTED | `payment_id` path UUID | `200 PaymentRead` | N/A | `view_payment` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `PaymentQueries.get_payment` |
| `/api/v1/payments/{payment_id}/allocations` | POST | DEFERRED | None in VS01 | None in VS01 | N/A | Not exposed | NOT IMPLEMENTED |
| `/api/v1/cash-movements` | POST | IMPLEMENTED | `CashMovementCreate` | `201 CashMovementRead` | REQUIRED | `create_cash_movement` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `CreateCashMovement` |
| `/api/v1/cash-movements/{movement_id}/reverse` | POST | IMPLEMENTED | `CashMovementReversalCreate` | `201 CashMovementRead` | REQUIRED | `reverse_cash_movement` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `ReverseCashMovement` |
| `/api/v1/shifts/{shift_id}/cash-position` | GET | IMPLEMENTED | `shift_id` path UUID | `200 CashPositionRead` | N/A | `view_shift` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `GetCashPosition` |
| `/api/v1/shifts/{shift_id}/close` | POST | IMPLEMENTED | `CashCloseRequest` | `201 CashCloseRead` | REQUIRED | `declare_observed_cash` + `close_shift` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `CloseShift` |
| `/api/v1/shifts/{shift_id}/cash-close` | GET | IMPLEMENTED | `shift_id` path UUID | `200 CashCloseRead` | N/A | `view_shift` (see [PERMISSIONS.md](../security/PERMISSIONS.md)) | `GetCashClose` |

The Sale and Payment collection reads are deliberately narrow operational history
contracts: newest-first, offset-based, and capped at 100 rows per request. They return
existing immutable read schemas and introduce no new financial state. A separate
allocation command remains `DEFERRED`: VS01 supports only a Payment and its one
allocation created atomically. Exposing a later allocation write would invent an
unallocated/partial lifecycle.

The cash Payment command is `FROZEN` by PAYMENT-SPEC-002. Its initial
verification state is `RECORDED`, and `source` does not exist in the VS01 cash
contract. The request identifies the Sale; the server derives the Shift from
that Sale and creates the Payment plus its allocation atomically.

## Schema matrix

| Schema | Fields | Money format | Currency | Status | Source | State |
| --- | --- | --- | --- | --- | --- | --- |
| `SaleCreate` | `branch_id`, `register_id`, `shift_id`, `sale_number`, `total_amount`, `currency` | Positive exact decimal string | Explicit ISO 4217; must match Business and Shift | N/A | Financial invariants: Sale | FROZEN |
| `SaleRead` | SaleCreate fields + `id`, `business_id`, `created_by_user_id`, `status`, `occurred_at`, `created_at` | Same | Historical snapshot | `RECORDED` only | Financial invariants: Sale | FROZEN |
| `CashPaymentCreate` | `sale_id`, `method`, `amount`, `currency` | Positive exact decimal string equal to Sale total | Explicit; must match Sale, derived Shift, Business | Creates `RECORDED` | Financial invariants; PAYMENT-SPEC-002 | FROZEN |
| `CashPaymentRead` | `id`, `business_id`, `shift_id`, `created_by_user_id`, `method`, `amount`, `currency`, `verification_status`, `occurred_at`, `created_at`, `allocation` | Same | Historical snapshot | `RECORDED` only | Financial invariants; PAYMENT-STATES; PAYMENT-SPEC-002 | FROZEN |
| `PaymentAllocationRead` | `payment_id`, `sale_id`, `allocated_amount`, `currency` | Positive exact decimal string equal to Payment and Sale total | Historical snapshot equal to Payment, Sale, Shift, Business | N/A | DOMAIN; VS01; PAYMENT-SPEC-002 | FROZEN |
| `CashMovementCreate` | `shift_id`, `type`, `amount`, `currency`, `reason` | Positive exact decimal string | Explicit; must match Shift and Business | N/A | Financial invariants: CashMovement | FROZEN |
| `CashMovementReversalCreate` | `reason` | No client amount | Derived from target | N/A | Financial invariants: linked compensation | FROZEN |
| `CashMovementRead` | `id`, `business_id`, `shift_id`, `type`, `amount`, `currency`, `reason`, `reverses_cash_movement_id`, `created_by_user_id`, `occurred_at`, `created_at` | Positive exact decimal string | Historical snapshot | N/A | Financial invariants: CashMovement | FROZEN |
| `CashPositionRead` | `shift_id`, `currency`, `opening_cash`, `cash_payments`, `cash_in`, `payout`, `cash_drop`, `reversals`, `expected_cash`, `calculated_at` | Non-negative exact decimal strings | One common currency | N/A | Reconciliation formula; financial invariants | FROZEN |
| `CashMovementReversalBreakdown` | `cash_in`, `payout`, `cash_drop` | Non-negative exact decimal strings | Inherited from CashPosition | N/A | Reversal contribution to formula | FROZEN |
| `CashCloseRequest` | `observed_cash`, `currency` | Non-negative exact decimal string | Explicit; must match Shift and Business | N/A | Financial invariants: observed cash | FROZEN |
| `CashCloseRead` | Identity, actor/time, component breakdown, expected, observed, difference, status | Components non-negative; difference signed | Historical snapshot | `BALANCED` or `DIFFERENCE` | Financial invariants: CashClose | FROZEN |
| `ProblemDetail` | `type`, `title`, `status`, `detail`, `instance`, `request_id`, `application_code` | N/A | N/A | N/A | Implemented error envelope | FROZEN |

## Financial schemas

All object fields shown are required unless explicitly nullable. All objects
reject additional properties.

### SaleCreate

| Field | Type | Constraint |
| --- | --- | --- |
| `branch_id` | UUID string | Must belong to active Business. |
| `register_id` | UUID string | Must belong to `branch_id` and active Business. |
| `shift_id` | UUID string | Must be open and belong to `register_id` and active Business. |
| `sale_number` | string | Non-empty; unique in active Business. Normalization and length remain an implementation-contract follow-up. |
| `total_amount` | money string | Strictly greater than `"0.00"`. |
| `currency` | currency string | Must equal Business and Shift currency. |

Example:

```json
{
  "branch_id": "018f01b5-5fc8-7d9d-a062-4e1ed10de327",
  "register_id": "018f01b5-7f17-73b2-99df-a8bbd165710a",
  "shift_id": "018f01b5-a2db-7cb6-9d62-a6bed3b2d425",
  "sale_number": "V-000001",
  "total_amount": "150.50",
  "currency": "PEN"
}
```

### SaleRead

`SaleRead` contains every `SaleCreate` field plus:

| Field | Type | Constraint |
| --- | --- | --- |
| `id` | UUID string | Server-generated. |
| `business_id` | UUID string | Server-derived ownership snapshot. |
| `created_by_user_id` | UUID string | Authenticated actor. |
| `status` | string | Constant `RECORDED`. |
| `occurred_at` | UTC date-time string | Server-generated for FIN-001. |
| `created_at` | UTC date-time string | Server-generated. |

Creation records a commercial obligation only. Every Sale field is immutable.
There is no generic update or delete endpoint and no lifecycle transition in
FIN-001.

### CashPaymentCreate and PaymentAllocationRead

The only VS01 payment shape is one cash Payment and one allocation created in
the same transaction. The frozen request is:

| Field | Type | Constraint |
| --- | --- | --- |
| `sale_id` | UUID string | `RECORDED` Sale in the active Business, with no existing allocation. |
| `method` | string | Constant `CASH`. |
| `amount` | money string | Strictly positive and exactly equal to `Sale.total_amount`. |
| `currency` | currency string | Must equal Sale, Sale-derived Shift, and Business currency. |

`shift_id` is not accepted in the request. The server derives
`Payment.shift_id=Sale.shift_id`, locks that Shift, and requires it to remain
`OPEN`. This avoids accepting two independently supplied operational contexts.

Example:

```json
{
  "sale_id": "018f01b5-d2f5-780a-80ba-45bb21b758d8",
  "method": "CASH",
  "amount": "150.50",
  "currency": "PEN"
}
```

The command accepts only the single-payment happy path:
`Payment.amount`, `PaymentAllocation.allocated_amount`, and
`Sale.total_amount` are equal. It creates exactly one allocation. This narrow
rule avoids exposing any unspecified allocation lifecycle. A Sale with any
existing allocation is rejected; FIN-001 does not combine, replace, or extend
allocations.

`CashPaymentRead` contains `id`, `business_id`, `shift_id`,
`created_by_user_id`, `method`, `amount`, `currency`, `verification_status`,
`occurred_at`, `created_at`, and one nested `allocation`.
`verification_status` is the constant `RECORDED`. For cash this means the
authorized physical-tender record and its full allocation committed; it does
not mean external funds confirmation. The nested `PaymentAllocationRead`
contains exactly `payment_id`, `sale_id`, `allocated_amount`, and its explicit
currency snapshot.

`source` is not accepted, derived, persisted as part of FIN-001, or returned.
Values such as `MANUAL`, `CASH_REGISTER`, or `OPERATOR_ENTRY` are not part of
the MVP contract. Cash also has no dependency on Yape, Plin, a bank,
FinancialInstitution, PaymentEvidence, extraction, or OCR.

The write transaction performs these contract steps as one unit:

1. claim/validate the Business-scoped idempotency key;
2. resolve the Sale within the active Business visibility boundary;
3. derive, lock, and re-read the Sale's Shift and require `OPEN`;
4. validate the full amount, no prior allocation, and common currency;
5. insert the `RECORDED` Payment with server-derived Business, Shift, actor, and
   timestamps;
6. insert the one equal, same-currency PaymentAllocation;
7. persist `CASH_PAYMENT_RECORDED`, the completed idempotency response, and any
   already-required outbox fact; and
8. commit once.

Any failure before commit, including Payment insert or allocation insert
failure, rolls back the entire transaction. It leaves no Payment, allocation,
AuditEvent, outbox fact, completed idempotency result, or expected-cash
contribution. An internal persistence failure uses the implemented safe
`500 internal_error` envelope; details are logged with the request ID and are
not exposed.

#### Cash Payment failure semantics

| Condition | HTTP result | Transaction result |
| --- | --- | --- |
| Sale not found in active Business | `404 sale_not_found` | No Payment or allocation; no domain mutation. |
| `sale_id` belongs to another Business | `404 sale_not_found` | Same response as absence; no tenant existence leak and no mutation. |
| Sale-derived Shift is not `OPEN` when locked | `409 shift_not_open` | Complete rollback; no Payment or allocation. |
| Request, Business, Shift, Sale, Payment, or allocation currency would differ | `409 currency_mismatch` | Complete rollback; no Payment or allocation. |
| Sale already has an allocation | `409 sale_already_allocated` | No second Payment or allocation. |
| Payment amount differs from Sale total | `409 payment_amount_mismatch` | No partial, split, or overpaid record. |
| Payment insert fails | `500 internal_error` | Complete rollback; no Payment, allocation, completed idempotency result, audit, outbox, or cash-position effect. |
| Allocation insert fails after Payment insert | `500 internal_error` | Payment insert is rolled back with the rest; no orphan Payment or partial allocation. |
| Same Business key is reused for a different canonical request | `409 idempotency_conflict` | Existing result is unchanged; new request performs no mutation. |

An identical retry after a committed result returns that stored HTTP status and
body, including the original Payment and allocation identifiers, without
executing these steps again.

Cash tender contributes once to `cash_payments` through the persisted Payment
and allocation. It does not create a second drawer movement. Full allocation
makes sale-level outstanding amount zero as a derived reconciliation result;
`Sale.status` remains `RECORDED`.

### CashMovementCreate

| Field | Type | Constraint |
| --- | --- | --- |
| `shift_id` | UUID string | Open Shift in active Business. |
| `type` | string | One of `CASH_IN`, `PAYOUT`, `CASH_DROP`. |
| `amount` | money string | Strictly greater than `"0.00"`. |
| `currency` | currency string | Must equal Shift and Business currency. |
| `reason` | string | Required, non-blank explanation. Catalog and maximum length remain an implementation-contract follow-up. |

Opening cash exists only on Shift. Sale tender exists only as Payment plus
allocation. CashMovement is reserved for independent physical-drawer facts.

### CashMovementReversalCreate and CashMovementRead

The reversal request contains only a required non-blank `reason`; the target is
the `{movement_id}` path parameter. Amount, currency, Shift, and opposite effect
are derived from the target and cannot be supplied by the client.

`CashMovementRead.type` is one of `CASH_IN`, `PAYOUT`, `CASH_DROP`, `REVERSAL`.
`reverses_cash_movement_id` is null for the first three types and the target UUID
for `REVERSAL`.

A reversal:

- targets one unreversed `CASH_IN`, `PAYOUT`, or `CASH_DROP` in the same Business
  and open Shift;
- copies the target amount and currency;
- contributes the exact opposite effect;
- is unique per target and cannot itself be reversed;
- creates a new immutable record and leaves its target unchanged.

No CashMovement update or delete endpoint exists.

### CashPositionRead

CashPosition is a derived, recalculable read model for an open Shift. It is not
a mutable accumulator and is not the official close snapshot.

| Field | Type | Meaning |
| --- | --- | --- |
| `shift_id` | UUID string | Source Shift. |
| `currency` | currency string | Common currency of every component. |
| `opening_cash` | money string | Shift opening snapshot. |
| `cash_payments` | money string | Gross qualifying cash Payments allocated to Sales. |
| `cash_in` | money string | Gross `CASH_IN` movements. |
| `payout` | money string | Gross `PAYOUT` movements. |
| `cash_drop` | money string | Gross `CASH_DROP` movements. |
| `reversals.cash_in` | money string | Gross amount of reversed cash-in targets. |
| `reversals.payout` | money string | Gross amount of reversed payout targets. |
| `reversals.cash_drop` | money string | Gross amount of reversed cash-drop targets. |
| `expected_cash` | money string | Derived result of the formula below. |
| `calculated_at` | UTC date-time string | Time the read model was calculated. |

```text
expected_cash =
    opening_cash
  + cash_payments
  + cash_in
  - reversals.cash_in
  - payout
  + reversals.payout
  - cash_drop
  + reversals.cash_drop
```

The refund component is zero in VS01 because no refund command exists. It is
preserved explicitly only in the immutable close snapshot below.

### CashCloseRequest and CashCloseRead

`CashCloseRequest` contains:

| Field | Type | Constraint |
| --- | --- | --- |
| `observed_cash` | money string | Non-negative physical count entered once by the closing actor. |
| `currency` | currency string | Must equal Shift and Business currency. |

The `shift_id` comes only from the path. Actor and close time are server-derived.

`CashCloseRead` is the immutable, one-per-Shift snapshot:

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | UUID string | CashClose identity. |
| `business_id` | UUID string | Ownership snapshot. |
| `shift_id` | UUID string | Unique closed Shift. |
| `currency` | currency string | Historical currency snapshot. |
| `opening_cash` | money string | Opening component. |
| `cash_payments` | money string | Gross allocated cash-sale component. |
| `net_cash_in` | money string | Cash-in after exact linked reversals. |
| `net_payouts` | money string | Payouts after exact linked reversals. |
| `net_cash_drops` | money string | Cash drops after exact linked reversals. |
| `cash_refunds` | money string | Constant `"0.00"` in VS01. |
| `expected_cash` | money string | Frozen derived expectation. |
| `observed_cash` | money string | Frozen physical count. |
| `difference_amount` | signed money string | `observed_cash - expected_cash`. |
| `status` | string | `BALANCED` when difference is zero; otherwise `DIFFERENCE`. |
| `closed_by_user_id` | UUID string | Server-derived closing actor. |
| `closed_at` | UTC date-time string | Server close time. |

The sign convention is fixed: negative is a shortage, positive is an overage,
and zero is balanced. `REVIEW_REQUIRED` remains a canonical future
reconciliation state, but no VS01 rule produces it.

The close command locks and re-reads the Shift, derives all components, inserts
the unique snapshot, writes audit/outbox facts, and transitions the Shift to
closed in one transaction. There is no second close, overwrite, recalculation,
observed-cash correction, reopen, or corrected-close endpoint in MVP.

## Problem Details

Financial errors use the implemented `application/problem+json` envelope:

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "The request conflicts with the current financial state.",
  "instance": "/api/v1/shifts/018f01b5-a2db-7cb6-9d62-a6bed3b2d425/close",
  "request_id": "req-01J6A9M0H4Y67A2H9YH0B3S4Q5",
  "application_code": "idempotency_conflict"
}
```

`detail` must be safe for clients. It must not expose another Business's
resource existence, stack traces, evidence, credentials, or internal error
messages.

## Error matrix

The business rule or failure condition may be frozen even when its public code
or chosen HTTP status is proposed. Proposed values must not be treated as
implemented codes.

| Code | HTTP status | When | Source | State |
| --- | ---: | --- | --- | --- |
| `invalid_money` | 422 | A money value is not an exact permitted decimal string, has a forbidden sign/scale, is zero when positivity is required, or is sent as a JSON number. | ADR-004; financial invariants | PROPOSED code/status; FROZEN condition |
| `currency_mismatch` | 409 | Command currency differs from Business, Shift, or related record currency. | Financial invariants | PROPOSED code/status; FROZEN condition |
| `shift_not_open` | 409 | A financial mutation targets a Shift that is not open. | Financial invariants | PROPOSED code/status; FROZEN condition |
| `shift_already_closed` | 409 | A non-replay close targets an already closed Shift. | Financial invariants | PROPOSED code/status; FROZEN condition |
| `resource_not_found` | 404 | A target is absent within the active Business visibility boundary. Existing modules use entity-specific codes; this umbrella code is not frozen. | Implemented tenant-isolated lookup pattern | PROPOSED |
| `sale_not_found` | 404 | Cash Payment `sale_id` is absent in the active Business. A Sale belonging to another Business is indistinguishable from absence. | PERMISSIONS tenant boundary; PAYMENT-SPEC-002 | FROZEN for cash Payment |
| `sale_already_allocated` | 409 | The selected Sale already has an allocation; VS01 cannot add, replace, split, or overpay it. | VS01; PAYMENT-SPEC-002 | FROZEN for cash Payment |
| `payment_amount_mismatch` | 409 | Cash Payment amount differs from `Sale.total_amount`. | VS01; PAYMENT-SPEC-002 | FROZEN for cash Payment |
| `business_access_denied` | 403 | Authenticated user is not a member of the selected Business. | Implemented Business context | FROZEN and IMPLEMENTED |
| `idempotency_key_required` | 422 | A financial command omits or supplies an empty `Idempotency-Key`. | API-CONTRACT-001; ADR-005 | PROPOSED code/status; FROZEN requirement |
| `idempotency_conflict` | 409 | A Business-scoped key is reused with a different command, target, actor, or payload. | ADR-005; financial invariants | PROPOSED code/status; FROZEN behavior |
| `cash_movement_not_reversible` | 409 | Target is already reversed, is itself a reversal, belongs to another Shift/Business, or the Shift is closed. Cross-Business targets may instead be hidden as not found. | Financial invariants | PROPOSED code/status; FROZEN condition |
| `sale_number_conflict` | 409 | Sale number already exists in the active Business. | Logical schema uniqueness | PROPOSED |
| `internal_error` | 500 | Payment, allocation, audit, idempotency, required-outbox, or other unexpected persistence work fails before commit. The complete transaction is rolled back and internal details are not exposed. | Implemented error envelope; PAYMENT-SPEC-002 | FROZEN behavior; code/status IMPLEMENTED |

Authentication failures continue to use `authentication_required` with `401`.
Authorization permissions are frozen by AUTHZ-001 in
[PERMISSIONS.md](../security/PERMISSIONS.md); insufficient permissions return
`403` with `application_code: "permission_denied"`.

## Implemented API alignment

At base SHA `55aa1ec183ddd8e8fdbe532846915facecbb50b0`:

| Area | Implemented paths | Alignment result |
| --- | --- | --- |
| Business | `GET /api/v1/businesses/current` | Preserved in implementation OpenAPI with request Business selector and response schema. |
| Branch | `POST/GET /api/v1/branches`, `GET /api/v1/branches/{branch_id}` | Preserved under `/api/v1`; request, response, and known error contracts documented. |
| Register | `POST/GET /api/v1/registers`, `GET /api/v1/registers/{register_id}` | Preserved under `/api/v1`; optional branch filter and known conflicts documented. |
| Shift | `POST /api/v1/shifts/open`, `GET /api/v1/shifts/current`, `GET /api/v1/shifts/{shift_id}` | Preserved under `/api/v1`; unimplemented close removed from implementation OpenAPI. |

The old OpenAPI file mixed these implemented paths with unimplemented `/v1`
financial/evidence/anomaly paths. It now represents only the implemented public
surface. No financial target path is added to it.

Two runtime mismatches remain deliberately unfixed because this task may not
change backend code:

1. `OpenShiftRequest.opening_cash` currently uses permissive Decimal coercion,
   so a JSON number can reach the runtime. The public OpenAPI advertises only
   the exact-string form required by ADR-004.
2. Current Shift persistence/read schemas do not contain the currency snapshot
   required by the frozen financial invariants. Business currency is available,
   but that does not create a historical Shift snapshot.

## Contradictions and decisions

| Evidence conflict | Contract decision |
| --- | --- |
| Historical OpenAPI mixed `/api/v1` implemented routes with `/v1` future routes. | Implemented OpenAPI contains only real `/api/v1` routes; financial targets live here. |
| Web mock models differ from the frozen money boundary. | Mock representation is not an HTTP contract; exact decimal strings plus currency are canonical. |
| Web mock duplicates opening/cash-sale effects as drawer movements. | Opening is Shift-owned; cash sale is Payment plus allocation; neither creates a duplicate CashMovement. |
| Web mock close labels differ from domain reconciliation states. | Persist only `BALANCED` or `DIFFERENCE` in VS01; shortage/overage are derived from the sign. |
| Logical Payment schema lists lifecycle fields, but the cash Payment boundary did not freeze initial values. | Cash starts and remains `RECORDED` in VS01; the response exposes `verification_status`. |
| Logical Payment schema names `source`, but no reviewed cash rule defines it. | `source` does not exist in the VS01 cash request, persistence contract, or response; no value is invented. |
| FIN-SPEC's idempotency command table omitted create Payment, while API-CONTRACT-001 required it. | PAYMENT-SPEC-002 adds cash Payment + allocation to ADR-005 and the domain command table; the header is required. |
| Proposed cash request accepted both Sale and Shift identifiers. | Request accepts only `sale_id`; the server derives and locks the Sale's Shift. |

## Still open and STOP conditions

- Additional Sale/Payment filtering and cursor pagination remain deferred. The implemented
  operational lists expose only the frozen bounded `limit`/`offset` contract above.
- Sale-number normalization and length, reason length/catalog, and the public
  resource-not-found code strategy require small implementation contracts.
- No payment refund/reversal, digital method, evidence, allocation lifecycle,
  Sale lifecycle transition, Shift reopen, close correction, or multi-currency
  behavior is authorized here.

These later/read concerns do not block the frozen FIN-001 Sale, cash Payment +
allocation, or CashMovement write contracts.

## Change boundary

PAYMENT-SPEC-002 changes documentation only. It does not implement FIN-001,
backend code, database migrations, worker code, frontend code, or an OpenAPI
path that does not exist in the application.
