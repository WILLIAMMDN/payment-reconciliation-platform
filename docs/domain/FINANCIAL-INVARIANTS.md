# Financial Money, Cash, and Close Contracts

Status: Frozen for FIN-001 and FIN-002 by FIN-SPEC-001 and PAYMENT-SPEC-002.
FIN-001 has no remaining contract blocker.

This document specifies contracts; it does not authorize implementation of any
financial entity, migration, endpoint, or UI change.

## Authority and evidence

The authority order used here is:

1. [`AGENTS.md`](../../AGENTS.md) financial invariants.
2. Accepted ADRs, especially [ADR-004](../adr/ADR-004-money.md) and
   [ADR-005](../adr/ADR-005-outbox-idempotency.md).
3. Current domain documents.
4. The approved Vertical Slice 01.
5. Real backend behavior.
6. Frontend and in-memory mock behavior.
7. Inference.

Evidence labels have these meanings:

- `FROZEN`: an authoritative source already made the decision.
- `DOCUMENTED_BUT_AMBIGUOUS`: a source names the concept but not enough
  semantics to implement it safely.
- `IMPLEMENTED_ONLY_IN_MOCK`: behavior exists only in the web mock.
- `UNDEFINED`: no reviewed source makes the decision.
- `CONFLICTING`: reviewed sources or code imply incompatible contracts.

FIN-SPEC-001 and PAYMENT-SPEC-002 resolve an ambiguity only where this document
states a final decision. Items in **Open questions** remain unresolved and must
not be implemented by inference.

## Contradictions resolved

1. **Money transport:** the mock uses `amountMinor: number` and parses input
   through `parseFloat`, but ADR-004 selects `NUMERIC/Decimal` and AGENTS forbids
   float. The ADR wins. API money is a decimal string; mock numeric fields are
   not a contract.
2. **Opening cash:** the logical schema and VS01 put opening cash on Shift, while
   the mock also creates an `INITIAL` CashMovement. Shift is the sole source of
   truth. No opening movement is persisted.
3. **Cash sale:** the mock records both a cash Payment and a `SALE` CashMovement,
   while the domain model separates Payment from CashMovement. A cash sale is a
   real `Payment(method=CASH)` allocated to a Sale. It is not also a
   CashMovement, preventing double count.
4. **Difference state:** the domain reconciliation status is `BALANCED |
   DIFFERENCE | REVIEW_REQUIRED`; the mock uses `BALANCED | DEFICIT | SURPLUS`.
   The domain status wins. Shortage and overage are presentation classifications
   derived from the sign, not stored close statuses.
5. **Sale lifecycle:** the mock has `COMPLETED | CANCELLED`, but no authoritative
   domain document defines sale cancellation. Those mock states are not adopted.

## Money contract

### Canonical representations

| Boundary | Frozen representation |
| --- | --- |
| API JSON | Decimal string with exactly two fractional digits plus an adjacent ISO 4217 currency, for example `{"total_amount":"150.50","currency":"PEN"}`. JSON numeric money is invalid. |
| Python | `Decimal` inside an immutable Money value object that binds amount and currency. No construction from binary float. |
| PostgreSQL | `NUMERIC(18,2)` plus `CHAR(3)` ISO currency. No floating-point database type. |
| Angular HTTP model | Decimal string plus currency, unchanged from JSON. |
| Angular exact local arithmetic | Native `bigint` minor units produced by digit parsing only, then rendered or serialized back through string operations. |

Decimal strings use `.` as the separator, exactly two fractional digits, and no
grouping, currency symbol, comma, leading `+`, or exponent. Amount magnitudes are
non-negative. Only explicitly signed concepts, currently `difference_amount`,
may be negative.

Input with more than two fractional digits is rejected; it is not silently
rounded. Addition and subtraction are exact. Taxes, fees, discounts,
multiplication, division, FX, and their rounding modes are outside VS01 and need
a later decision before implementation.

The web must not calculate authoritative expected cash or close difference. It
may compute an exact preview using `bigint`, but the close response from the
backend replaces that preview.

These rules avoid:

- `0.1 + 0.2` drift, because neither API nor domain arithmetic uses binary float;
- rounding drift, because scale is validated and no implicit rounding occurs;
- currency ambiguity, because amount never travels without currency context;
- double conversion, because decimal-to-minor conversion occurs only at the UI
  arithmetic boundary and never through a JSON number.

## Currency contract

- Business owns the operational default currency.
- The MVP has exactly one active currency per Business and performs no currency
  conversion or mixed-currency operation.
- Sale, Payment, PaymentAllocation, CashMovement, and CashClose persist currency
  explicitly as a historical snapshot. Shift opening money also has a currency
  snapshot at open.
- Every financial command verifies that its currency equals the Shift and
  Business currency. Cross-currency allocation, movement, or close is rejected.
- Business currency may be changed only before the first financial record or
  Shift exists. It is immutable afterward in the MVP. A later currency migration
  must be a separately specified operation and must never rewrite historical
  records.

This explicit snapshot policy is intentionally not a multi-currency design. It
prevents a future Business setting change from changing the meaning of history.

## Sale contract

### Meaning and minimum record

`Sale created` means that the Business recorded a commercial obligation. It does
not mean that money was received, a Payment was confirmed, the Sale is balanced,
or reconciliation succeeded.

The minimum FIN-001 Sale contains:

- UUID identity;
- `business_id` ownership;
- `branch_id`, `register_id`, and `shift_id` operational context;
- server-derived `created_by_user_id`;
- Business-unique `sale_number`;
- `total_amount` and explicit `currency`;
- server `occurred_at` and `created_at` timestamps in UTC;
- the single initial state `RECORDED`.

The server derives Business and actor from authenticated context and validates
that Branch, Register, and Shift form one same-Business ownership chain. IDs in a
request are selectors, never proof of tenancy or authorization.

`total_amount` is the exact positive amount submitted for the commercial
obligation. FIN-001 does not invent SaleItems, taxes, discounts, gross amount, or
a formula for total. Logical-schema fields for those later concepts are not part
of this slice.

All listed fields are immutable. FIN-001 exposes no generic Sale update. The
record may acquire only an explicit, separately specified void/reversal outcome
later; it is never deleted.

`Sale cancelled/voided` is **UNDEFINED**. The mock `CANCELLED` value is not
authoritative. FIN-001 must not implement cancellation, void, refund, or a
transition out of `RECORDED`.

Creating a Sale for a Shift requires the Shift to be open. Authorization uses
the `create_sale` permission frozen in
[`PERMISSIONS.md`](../security/PERMISSIONS.md).

## CashMovement contract

A CashMovement is an immutable operational fact that changes expected physical
cash independently of a Sale payment. Its minimum record contains UUID,
Business, Shift, type, positive amount, explicit currency, required reason,
server-derived actor, `occurred_at`, and `created_at`. For MVP commands both
timestamps are server-generated; backdating is not accepted.

### Frozen VS01 taxonomy

| Type | Effect on expected cash | Requires Sale | Actor | Editable | Reversible | Reason | Included in close |
| --- | ---: | --- | --- | --- | --- | --- | --- |
| `CASH_IN` | increases | no | required | no | yes, while open | required | yes |
| `PAYOUT` | decreases | no | required | no | yes, while open | required | yes |
| `CASH_DROP` | decreases | no | required | no | yes, while open | required | yes |
| `REVERSAL` | exact opposite of its target | no | required | no | no | required | yes |

`REVERSAL` additionally requires `reverses_cash_movement_id`, targets one
unreversed `CASH_IN`, `PAYOUT`, or `CASH_DROP` in the same Business and Shift,
uses the same amount and currency, and is unique per target. The target remains
unchanged. The reversal itself is a new immutable record.

The MVP taxonomy does **not** include:

- `OPENING_FLOAT` or `INITIAL`: opening money belongs to Shift;
- `SALE_CASH` or `SALE`: cash tender belongs to Payment and allocation;
- `ADJUSTMENT`: an unsigned catch-all would make the close unexplained;
- refund: cash refund semantics are not defined in VS01.

No CashMovement can be edited or deleted. A valid correction before close uses
the defined compensating reversal.

## Opening cash and expected cash

Opening cash is physical drawer money declared by the opening actor when the
Shift opens. The Shift opening snapshot is the one source of truth. It is not
duplicated as a CashMovement and cannot be edited through the financial slices.

The canonical close formula is:

```text
expected_cash =
    opening_cash
  + cash_sales
  + net_cash_in
  - cash_refunds
  - net_payouts
  - net_cash_drops
```

For VS01:

- `cash_sales` is the sum of cash Payments recorded for the Shift and allocated
  to Sales, excluding a future explicitly reversed/refunded payment outcome;
- `net_cash_in`, `net_payouts`, and `net_cash_drops` are sums of the corresponding
  CashMovement type after applying any `REVERSAL` as the exact opposite signed
  contribution of its target;
- `cash_refunds` is zero because refund behavior is outside VS01 and must not be
  simulated with a generic movement;
- all inputs must have the same currency.

Expected cash is derived deterministically from persisted records under a
database transaction. It is not maintained as a mutable running total. Before
close it may be recalculated; at close the result and its component breakdown
become an immutable snapshot.

This formula treats a recorded cash payment as expected drawer cash without
claiming that unrelated digital funds are confirmed. It preserves the invariant
that evidence analysis is not funds confirmation.

## Observed cash, difference, and status

`observed_cash` is the non-negative physical count declared by the authenticated
closing actor at the close command. It is entered once while the Shift is open,
uses the Shift currency, and is stored in the completed close snapshot.

The backend computes:

```text
difference_amount = observed_cash - expected_cash
```

The sign has one meaning everywhere:

- zero: balanced;
- negative: shortage (`faltante`);
- positive: overage (`sobrante`).

The persisted VS01 reconciliation/close status is:

- `BALANCED` when the difference is zero;
- `DIFFERENCE` when the difference is non-zero.

`REVIEW_REQUIRED` remains a documented reconciliation state for later workflows,
but VS01 has no rule that produces it. `SHORTAGE`, `OVERAGE`, `DEFICIT`, and
`SURPLUS` are not persisted statuses. They may be derived UX labels from the
signed amount.

Observed cash cannot be corrected after close. Reopen/dispute behavior is
undefined; therefore no correction command exists in FIN-002.

## CashClose snapshot

CashClose is the immutable accounting-operational snapshot of one Shift close.
There is at most one CashClose per Shift.

The snapshot persists:

- UUID, `business_id`, and `shift_id`;
- currency;
- opening cash;
- gross cash-sales component;
- net `CASH_IN`, `PAYOUT`, and `CASH_DROP` components;
- cash refunds component, zero in VS01;
- `expected_cash`;
- `observed_cash`;
- signed `difference_amount`;
- `BALANCED` or `DIFFERENCE` status;
- server-derived `closed_by_user_id` and server `closed_at` UTC timestamp.

The component breakdown, expected amount, observed amount, difference, status,
actor, and time are historical facts. The official CashClose is never recalculated
or overwritten if source data or later rules change. A read model may recompute a
comparison for diagnostics, but it cannot replace the official snapshot.

## Post-close mutability

| Attempt for the closed Shift | Rule |
| --- | --- |
| Create Sale | `FORBIDDEN` |
| Create Payment or allocation | `FORBIDDEN` |
| Create CashMovement | `FORBIDDEN` |
| Edit CashMovement | `FORBIDDEN` always |
| Delete CashMovement | `FORBIDDEN` always |
| Reverse CashMovement | `FORBIDDEN`; reversal must occur before close |
| Change observed cash | `FORBIDDEN` |
| Reopen Shift | `UNDEFINED`; no MVP command may expose it |
| Close a second time | `FORBIDDEN`; an identical retry with the same idempotency key replays the first response |

No backdated mutation may enter a closed Shift. A future correction requires an
explicit audited dispute/reopen contract; this document does not invent one.

## Idempotency contract

| Command | Requirement |
| --- | --- |
| Create Sale | `REQUIRED` |
| Create cash Payment + PaymentAllocation | `REQUIRED` |
| Create CashMovement | `REQUIRED` |
| Reverse CashMovement | `REQUIRED` |
| Close Shift / create CashClose | `REQUIRED` |

Keys and replay behavior follow ADR-005:

- unique scope is `(business_id, key)` across financial command types;
- the request hash covers command identity, target, canonical validated payload,
  and server-derived actor identity;
- same key and same request replay the stored status and body;
- same key with any different command, target, or payload returns conflict and
  performs no mutation;
- concurrent duplicates are serialized by the PostgreSQL unique constraint;
- financial-command keys have no expiry in MVP.

## Transaction and concurrency contract

The following mechanism is required and is sufficient for the current
PostgreSQL architecture:

1. Each Shift-scoped financial command starts one PostgreSQL transaction and
   obtains a row lock on the target Shift.
2. It re-reads and validates Business ownership and open/closed state under the
   lock.
3. A close computes all components, inserts the unique CashClose snapshot,
   records audit/outbox facts, and transitions the Shift to closed in that same
   transaction.
4. Sale, cash Payment, allocation, and CashMovement creation for a Shift use the
   same Shift row-lock protocol before inserting.
5. A unique constraint on `cash_closes.shift_id` provides a second guard against
   two closes. Tenant-consistent foreign-key or equivalent checks must prevent a
   cross-Business Shift reference.
6. Idempotency uses its Business-scoped unique constraint in the command
   transaction. A concurrent loser waits for the winner and then replays or
   conflicts according to the stored request hash.
7. A cash Payment and its one PaymentAllocation are one write unit. Both rows,
   the completed idempotency result, the `CASH_PAYMENT_RECORDED` AuditEvent, and
   any already-required outbox fact commit together. A failure at any point
   rolls the transaction back completely.

Consequences:

- If a movement transaction locks and commits first, the close includes it.
- If the close locks and commits first, the later movement sees a closed Shift
  and is rejected.
- Of two different close commands, one can complete; the other is rejected as
  already closed. Two identical requests with one key produce one close and one
  replay.

No advisory lock or Redis lock is needed. An optimistic version may be useful for
other Shift updates, but it does not replace this close protocol.

## Audit contract

Successful VS01 actions emit these immutable AuditEvents in the same transaction
as their financial fact:

| Action | Entity | Before | After |
| --- | --- | --- | --- |
| `SALE_CREATED` | Sale | null | immutable created Sale snapshot |
| `CASH_PAYMENT_RECORDED` | Payment | null | immutable cash Payment snapshot including its allocation |
| `CASH_MOVEMENT_CREATED` | CashMovement | null | immutable movement snapshot |
| `CASH_MOVEMENT_REVERSED` | reversal CashMovement | null | reversal snapshot including target ID |
| `CASH_CLOSE_COMPLETED` | CashClose | null | immutable close snapshot and component breakdown |

Each event contains the documented minimum: UUID, Business, server-derived actor,
entity type and ID, action, UTC occurrence timestamp, request/correlation ID, and
before/after JSON. Audit JSON explains the action but never replaces the
relational financial record as source of truth.

`Sale voided` is undefined because the command is undefined. `Close requested`
and rejected/failed close attempts do not create financial AuditEvents in VS01
because no mutation committed; they remain structured operational/security logs
with request ID. A later security-audit retention requirement may expand this
without changing the financial event meanings.

AuditEvent and OutboxEvent are different records: audit is an immutable user and
domain accountability trail; outbox is mutable delivery infrastructure for a
reliable internal event.

## Append-oriented records

| Record | Classification | Rule |
| --- | --- | --- |
| Sale | immutable financial fact | insert once; no generic update/delete; future void must be explicit |
| Payment | immutable financial fact in VS01 | insert only with its full allocation; no update/delete/refund/reversal command |
| PaymentAllocation | immutable financial fact in VS01 | insert atomically with its Payment; no separate create/update/delete command |
| CashMovement | immutable financial fact | insert once; compensate with a new reversal |
| CashClose | immutable financial snapshot | insert once per Shift; never recalculate/overwrite/delete |
| AuditEvent | append-only event | insert only |
| Shift | mutable operational state | may transition through its separately owned lifecycle; closed financial facts remain immutable |
| IdempotencyKey | mutable control record | may move from in-progress to completed; not a financial ledger |
| OutboxEvent | mutable delivery record | payload is fixed, while publish time/attempt metadata may change |

This contract does not declare every database table append-only.

## Payment boundary

Cash in VS01 is a real payment method, not a CashMovement shortcut. A cash tender
uses `method=CASH` and has no dependency on Yape, Plin, a bank,
FinancialInstitution, PaymentEvidence, extraction, or OCR. `source` does not
exist in the VS01 cash-Payment contract: it is neither accepted, derived, nor
returned, and FIN-001 must not invent values such as `MANUAL`, `CASH_REGISTER`,
or `OPERATOR_ENTRY`.

The command input identifies one `RECORDED` Sale in the active Business by
`sale_id`. The server derives `Payment.business_id` from authenticated Business
context and derives `Payment.shift_id` from `Sale.shift_id`; `shift_id` is not a
cash-Payment request field. The derived Shift must still be `OPEN` when locked.
The persisted Payment and Sale therefore belong to the same Business and Shift.

The only VS01 shape is one cash Payment for one Sale and exactly one
PaymentAllocation. Before insertion the Sale must have no existing allocation.
The exact constraints are:

```text
Payment.method = CASH
Payment.amount = Sale.total_amount
Payment.currency = Sale.currency = Shift.currency = Business.currency
Payment.verification_status = RECORDED
PaymentAllocation.payment_id = Payment.id
PaymentAllocation.sale_id = Sale.id
PaymentAllocation.amount = Payment.amount
PaymentAllocation.currency = Payment.currency
```

`RECORDED` means an authorized actor recorded receipt of physical tender and the
Payment plus full allocation committed. It makes the cash amount eligible for
the Shift's expected-cash calculation; it is not external confirmation of funds.
It is the only Payment verification status produced for cash in VS01.

Payment and PaymentAllocation are inserted in one PostgreSQL transaction under
the Shift lock. Allocation failure, Payment failure, audit/idempotency failure,
or any other pre-commit failure rolls back the whole unit: no orphan Payment,
partial allocation, expected-cash contribution, or replayable success remains.
The successful command returns both persisted records. It never creates a
`SALE_CASH` CashMovement.

The full allocation makes sale-level outstanding amount zero as a derived
reconciliation result; it does not transition `Sale.status`, which remains
`RECORDED` in FIN-001.

This document does not define digital verification, OCR, evidence, refunds,
partial/split payments, overpayment, allocation lifecycle, or FIN-003. It only
forbids a design in which a `SALE_CASH` movement replaces Payment and prevents
the future many-to-many allocation model.

## Decision matrix

`Current state` describes evidence before FIN-SPEC-001; `Final decision` is the
contract after FIN-SPEC-001. The PAYMENT-SPEC-002 additions are recorded in the
focused matrix that follows.

| Decision | Current state | Source | Final decision | Rationale | Blocks FIN-001? | Blocks FIN-002? |
| --- | --- | --- | --- | --- | --- | --- |
| Money JSON | `CONFLICTING` | AGENTS, ADR-004, web mock, OpenAPI omission | Exact two-place decimal string + currency; JSON number forbidden | Preserves Decimal without binary float | no | no |
| Money Python | `FROZEN` | ADR-004 | `Decimal` in immutable Money value object | Exact arithmetic and currency binding | no | no |
| Money PostgreSQL | `FROZEN` | ADR-004, DB conventions | `NUMERIC(18,2)` + `CHAR(3)` | Existing accepted choice | no | no |
| Money frontend | `IMPLEMENTED_ONLY_IN_MOCK` | `money.ts` | Decimal-string transport; digit-parsed `bigint` only for exact preview | Avoids float and range loss | no | no |
| Currency ownership | `DOCUMENTED_BUT_AMBIGUOUS` | schema, ADR-004, MVP | Business default; explicit immutable snapshot on every financial fact | Preserves history without multi-currency | no | no |
| Business currency change | `UNDEFINED` | schema only | Allowed only before first Shift/financial fact; otherwise forbidden in MVP | Prevents reinterpretation of history | no | no |
| Sale total | `DOCUMENTED_BUT_AMBIGUOUS` | schema, Domain | Positive exact submitted `total_amount`; no tax/discount/item formula in FIN-001 | Avoids inventing pricing rules | no | no |
| Sale creation/status | `CONFLICTING` | Domain, schema, mock | Creation records an obligation in sole state `RECORDED`; no payment implication | Gives FIN-001 one unambiguous state | no | no |
| Sale void/cancel | `UNDEFINED` | mock only | Remains undefined and out of scope | Explicit instruction forbids invention | no, if omitted | no |
| Opening float | `CONFLICTING` | schema, VS01, mock | Shift opening money is sole source; no movement duplicate | Eliminates two sources of truth | no | no |
| CashMovement taxonomy | `CONFLICTING` | reconciliation terms, schema, mock | `CASH_IN`, `PAYOUT`, `CASH_DROP`, `REVERSAL` only | Every effect is explainable; no sale/opening duplicates | no | no |
| CashMovement mutability | `FROZEN` | AGENTS, DB conventions | Immutable, never delete; correct with unique compensating reversal while open | Preserves financial trail | no | no |
| Cash sale source | `CONFLICTING` | Domain, VS01, mock | Cash Payment + PaymentAllocation, never `SALE_CASH` movement | Prevents double count and preserves future model | no | no |
| Expected formula | `FROZEN` | Reconciliation | Opening + cash sales + net inflows - refunds - net payouts - net drops | Existing canonical formula, with refund zero in VS01 | no | no |
| Observed cash | `DOCUMENTED_BUT_AMBIGUOUS` | schema, Reconciliation, mock | One non-negative physical count entered by closing actor and snapshotted | Matches physical close meaning | no | no |
| Difference sign | `FROZEN` | Reconciliation, mock | observed - expected; negative shortage, positive overage | One convention everywhere | no | no |
| Difference status | `CONFLICTING` | Reconciliation vs mock | Persist `BALANCED` or `DIFFERENCE`; derive shortage/overage label from sign | Domain states outrank mock | no | no |
| CashClose snapshot | `DOCUMENTED_BUT_AMBIGUOUS` | Domain, schema | Immutable component breakdown and result, once per Shift | Preserves historical explanation | no | no |
| Post-close mutations | `FROZEN` | AGENTS, roadmap invariant | All new/backdated financial mutations forbidden; reopen undefined | Prevents changing a completed close | no | no |
| Reversal pattern | `DOCUMENTED_BUT_AMBIGUOUS` | AGENTS, DB conventions | New linked CashMovement with exact opposite effect; original unchanged | Explicit compensation, no deletion | no | no |
| Idempotency Sale | `DOCUMENTED_BUT_AMBIGUOUS` | ADR-005, roadmap invariant | `REQUIRED` | Sale creation is a critical financial mutation | no | no |
| Idempotency CashMovement | `DOCUMENTED_BUT_AMBIGUOUS` | ADR-005, roadmap invariant | `REQUIRED` for create and reverse | Prevents duplicate drawer effects | no | no |
| Idempotency Close | `FROZEN` | ADR-005, roadmap invariant | `REQUIRED` | Prevents duplicate close | no | no |
| Idempotency scope/retention | `DOCUMENTED_BUT_AMBIGUOUS` | schema, ADR-005 | Business-wide key; no expiry for financial keys in MVP | Existing unique scope; safe long-lived retry behavior | no | no |
| Close concurrency | `DOCUMENTED_BUT_AMBIGUOUS` | roadmap invariant, PostgreSQL ADR | Shift row lock + one transaction + unique close constraint | Deterministic ordering with current architecture | no | no |
| Append-only | `DOCUMENTED_BUT_AMBIGUOUS` | AGENTS, DB conventions | Sale/Movement/Close immutable; AuditEvent append-only; operational controls classified separately | Avoids over-declaring entire DB append-only | no | no |
| Audit events | `DOCUMENTED_BUT_AMBIGUOUS` | Domain, schema, VS01 | Audit successful Sale, cash Payment, movement, reversal, and close actions atomically | Covers committed critical mutations | no | no |
| Actor authorization | `FROZEN` | AUTHZ-001, PERMISSIONS | Canonical matrix frozen for `OWNER`, `ADMIN`, `WORKER` in `docs/security/PERMISSIONS.md` | Explicit least privilege and solo/team support | no | no |

### PAYMENT-SPEC-002 decision matrix

| Decision | Previous state | Final decision | Source | Rationale | Blocks FIN-001? |
| --- | --- | --- | --- | --- | --- |
| Cash Payment initial state | `UNDEFINED` | `verification_status=RECORDED`; only cash status produced in VS01 | PAYMENT-STATES; AGENTS invariant 1; PAYMENT-SPEC-002 | Records physical tender without misusing external-funds confirmation | no |
| Cash Payment source | Logical schema named `source`, semantics undefined | No `source` field or value exists in the VS01 cash contract | DOMAIN; MVP; PAYMENT-SPEC-002 | Cash needs no evidence-origin taxonomy and invented values add no current rule | no |
| Payment method | Cash named by MVP, wider logical schema possible | Constant `method=CASH`; no digital-provider/evidence dependency | MVP; VS01; DOMAIN | Freezes only the tender needed by VS01 | no |
| Atomic Payment + Allocation | Boundary documented but lifecycle blocked | `POST /api/v1/payments` creates exactly one Payment and one allocation in one transaction | DOMAIN; VS01; FIN-SPEC-001; PAYMENT-SPEC-002 | Prevents orphan payments and unallocated cash | no |
| Sale relation | Many-to-many model, VS01 cardinality not fully frozen | Request selects one Sale; one cash Payment allocates only to it; Sale must have no prior allocation | DOMAIN; VS01; PAYMENT-SPEC-002 | Supports the simple fully-paid slice without partial, split, or overpaid behavior | no |
| Shift relation | Payment and Sale both referenced Shift; request duplicated it | Payment Shift is derived from Sale; the derived Shift is locked and must be `OPEN` | FIN-SPEC-001 concurrency; PAYMENT-SPEC-002 | One operational context cannot diverge across request fields | no |
| Payment amount | Equality was proposed | `Payment.amount=Sale.total_amount`, strictly positive exact decimal | ADR-004; VS01; PAYMENT-SPEC-002 | Freezes only full payment | no |
| Allocation amount | Equality was proposed | One allocation with `amount=Payment.amount=Sale.total_amount` | DOMAIN; VS01; PAYMENT-SPEC-002 | Makes the simple Sale fully allocated atomically | no |
| Currency | Payment matched Sale/Shift/Business; allocation snapshot not explicit everywhere | Business, Shift, Sale, Payment, and allocation currencies must match; each persists its snapshot | ADR-004; FIN-SPEC-001; PAYMENT-SPEC-002 | Rejects mixed currency and preserves historical meaning | no |
| Idempotency | API required it; ADR/domain command list omitted Payment | `Idempotency-Key` required for cash Payment + allocation | ADR-005; API-CONTRACT-001; PAYMENT-SPEC-002 | Prevents duplicate tender and allocation on retries | no |
| Same key + same canonical payload | General replay rule existed | Business-wide match replays the original status and body, including the same Payment/allocation IDs | ADR-005 | Makes retry outcome stable without executing again | no |
| Same key + different payload | General conflict rule existed | `409 idempotency_conflict`; no mutation | ADR-005 | One Business-scoped key cannot represent two financial commands | no |
| Rollback | General transaction boundary existed; Payment failure cases were not explicit | Any Payment/allocation/audit/idempotency/required-outbox failure rolls back the entire write | AGENTS invariants; ADR-005; FIN-SPEC-001; PAYMENT-SPEC-002 | No orphan Payment, partial allocation, or false expected-cash contribution | no |

## Open questions

### Blocking before FIN-001

None. AUTHZ-001 froze role permissions and PAYMENT-SPEC-002 froze the cash
Payment write contract.

### Blocking before FIN-002

None. AUTHZ-001 froze close permissions, and PAYMENT-SPEC-002 froze that FIN-002
consumes only atomically committed, fully allocated cash Payments in `RECORDED`
status.

### Non-blocking / later

1. Sale void/cancel semantics, reason catalog, and who may void.
2. Refund and reversed cash-Payment semantics.
3. Reopen, dispute, or corrected-close workflow. Until defined, all are forbidden.
4. Partial, split, unallocated, and overpaid Payment behavior.
5. Taxes, fees, discounts, line items, and rounding modes.
6. Whether rejected authorization attempts need a retained security audit store
   beyond structured logs.
7. Multi-currency, currency migration, and currencies without two decimals.

## FIN-001 ready contract

FIN-001 is contract-ready with no remaining documentation blocker. The
implementer must use:

- ADR-004 money and currency representations;
- an immutable `RECORDED` Sale with exact positive total and Shift context;
- `POST /api/v1/payments` with `sale_id`, constant `method=CASH`, an amount equal
  to the Sale total, matching currency, and required `Idempotency-Key`;
- server-derived Payment Shift from the Sale, with the Shift locked and `OPEN`;
- `verification_status=RECORDED`, no cash `source`, and no digital provider,
  evidence, OCR, or institution dependency;
- exactly one same-currency PaymentAllocation created atomically with the
  Payment; no separate allocation write;
- complete rollback on Payment, allocation, audit, idempotency, or required
  outbox failure;
- no Sale void/cancel/update/delete behavior;
- Shift-owned opening cash;
- only `CASH_IN`, `PAYOUT`, `CASH_DROP`, and linked `REVERSAL` movements;
- no `INITIAL`, `SALE_CASH`, generic `ADJUSTMENT`, or refund movement;
- mandatory Business-scoped idempotency;
- Shift row locking and open-state validation;
- atomic successful-action AuditEvents;
- no Payment refund/reversal, partial/split/overpayment, unallocated payment,
  multi-Sale allocation, or Sale status transition;
- no implementation of CashClose, migration, endpoint, or UI beyond a
  separately authorized implementation task contract.

### Ten implementation answers

1. **Create Sale:** call `POST /api/v1/sales` with its required
   `Idempotency-Key`, exact positive `total_amount`, currency, and open Shift
   context. The resulting immutable Sale has `status=RECORDED`.
2. **Create cash Payment:** call `POST /api/v1/payments` with required
   `Idempotency-Key` and body `sale_id`, constant `method=CASH`, `amount`, and
   `currency`. Do not send `shift_id` or `source`.
3. **Create allocation:** the Payment command creates exactly one
   PaymentAllocation itself. There is no separate allocation write in VS01.
4. **Amount:** Payment amount, allocation amount, and Sale total are exactly
   equal and strictly positive; partial, split, unallocated, and overpaid writes
   are rejected or unavailable.
5. **State:** the cash Payment is created with
   `verification_status=RECORDED`; no other cash-Payment state or transition is
   produced in VS01.
6. **Currency:** Business, Shift, Sale, Payment, and PaymentAllocation currencies
   must match, and every financial record keeps the explicit snapshot.
7. **Shift:** the server derives Payment Shift from the Sale, locks it, requires
   `OPEN`, and persists the same `shift_id` on Payment. Only the committed,
   allocated Payment contributes to expected cash.
8. **Permission:** `create_cash_payment` is required; `OWNER`, `ADMIN`, and
   `WORKER` are `ALLOW` under AUTHZ-001.
9. **Idempotency-Key:** required and Business-wide with no expiry in MVP. Same
   key and canonical request replay the stored result; reuse for any different
   command, target, actor, or payload returns `409 idempotency_conflict`.
10. **Rollback:** Payment, allocation, idempotency result,
    `CASH_PAYMENT_RECORDED` AuditEvent, and any required outbox fact commit once
    or roll back together. No orphan Payment or partial allocation is possible.

## FIN-002 ready contract

FIN-002 is contract-ready for CashClose, difference, audit, and concurrency.
The implementer must:

- derive expected cash from persisted same-currency inputs using the canonical
  formula;
- accept one non-negative observed amount;
- compute signed difference as observed minus expected;
- persist only `BALANCED` or `DIFFERENCE` for VS01;
- create one immutable snapshot with the complete component breakdown;
- serialize Shift-scoped mutations and close on the Shift row;
- enforce one close per Shift and required idempotency;
- atomically close the Shift, create CashClose, AuditEvent, and required outbox
  fact;
- forbid every post-close financial mutation;
- expose no observed correction, second close, reopen, or dispute behavior.

## Future acceptance scenarios

All examples use one currency.

1. **Exact decimal boundary:** API accepts `"0.10"` and `"0.20"`; Python Decimal
   addition produces `"0.30"`. JSON `0.10`, exponent strings, commas, and three
   fractional digits are rejected.
2. **Balanced:** opening `100.00`, allocated cash sale `50.00`, payout `20.00`.
   Expected is `130.00`. Observed `130.00` gives difference `0.00` and status
   `BALANCED`.
3. **Shortage:** the same expected `130.00`, observed `125.00`, gives difference
   `-5.00`, status `DIFFERENCE`, and derived UX label shortage/faltante.
4. **Overage:** the same expected `130.00`, observed `135.00`, gives difference
   `5.00`, status `DIFFERENCE`, and derived UX label overage/sobrante.
5. **Movement reversal:** opening `100.00` plus `CASH_IN 30.00` gives expected
   `130.00`; its valid reversal restores expected to `100.00` without changing or
   deleting the original movement.
6. **Duplicate command:** two concurrent Sale requests with one Business, key,
   and payload create one Sale and return the same stored response.
7. **Key misuse:** the same Business/key with a different amount or command
   returns conflict and creates nothing.
8. **Concurrent close:** two different close commands serialize on Shift; exactly
   one CashClose commits. With the same key and payload, the second response is a
   replay.
9. **Movement racing close:** movement-first commit is included; close-first
   commit makes the movement fail because the Shift is closed.
10. **Post-close mutation:** Sale, Payment, allocation, movement, reversal,
    observed correction, and second close attempts all fail without changing the
    snapshot.
11. **No silent deletion:** deleting a Sale, CashMovement, CashClose, or AuditEvent
    through an application command is impossible.
12. **Currency mismatch:** a movement, payment, or close amount whose currency
    differs from the Shift/Business is rejected atomically.
13. **Cash Payment commit:** a full cash Payment for a Sale inserts one Payment
    and one equal allocation, returns `RECORDED`, and contributes exactly once to
    expected cash without creating a CashMovement.
14. **Cash Payment rollback:** forced Payment or allocation persistence failure
    leaves neither row, no audit/outbox/idempotency success, and no expected-cash
    contribution.
