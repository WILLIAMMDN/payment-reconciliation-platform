# FINAL-MVP-BACKEND-001 — backend completeness audit

Audit base: `origin/main` at `1a4d4fb79835dda0d60d76d183dbe469b63f58ef`.

This matrix records the runtime state inspected before implementation. Code and PostgreSQL
integration tests are treated as stronger evidence than historical release notes.

## MVP requirement matrix at base

| MVP requirement | Base state | Concrete evidence |
| --- | --- | --- |
| Create Business and atomic OWNER membership | Implemented | `CreateBusiness`, Business routes, `test_business_bootstrap.py` and `test_business_context.py`. |
| Configure SOLO/TEAM and FULL/DIGITAL_ONLY | Implemented | Business domain enums, audited update flow, migration `0017_capture_v2_payment_workflow`, workflow integration tests. |
| Create Branch and Register | Implemented | Tenant-scoped Branch/Register modules and `test_operational_context.py`. |
| Open and read Shift | Implemented | Shift module plus operational and financial integration journeys. |
| Record and read immutable Sale | Implemented | Sale command/read model, idempotency, audit/outbox, tenant predicates and PostgreSQL tests. |
| Record exact CASH Payment and allocation | Implemented | `RecordPayment`, `NUMERIC`/`Decimal`, Shift lock, atomic allocation and cash-ledger tests. |
| Cash movements and compensating reversals | Implemented | Append-oriented cash movement module, role/ownership rules and integration tests. |
| Close cash atomically with immutable snapshot | Implemented | `CloseShift`, unique CashClose per Shift, Shift lock, post-close guards and concurrency tests. |
| Record digital and standalone Payments | Implemented | Method permission gates plus Capture V2 `QUICK_CAPTURE`, stable `client_capture_id` and integration tests. |
| Private evidence upload/finalization | Implemented | S3/MinIO adapter, tenant-bound keys, size/MIME/SHA validation and real-storage tests. |
| Asynchronous OCR and detected fields | Implemented at current external boundary | Historical normalized extraction records remain; current online extraction is the Supabase `receipt-ocr` Edge Function and never grants financial authority. |
| Append-only human evidence review | Implemented | Evidence review revisions, eligibility, idempotency, audit/outbox and PostgreSQL tests. |
| Conservative duplicate detection | Implemented | Tenant-local detector, durable candidate pairs, protected terminal states and concurrency tests. |
| Generate immutable reconciliation snapshots | Implemented | Reconciliation detector, Shift locking, immutable run/anomaly records, idempotency, audit/outbox and PostgreSQL tests. |
| Resolve anomaly with reason and audit | Missing | Base reconciliation exposed only read operations and `OPEN`; no resolution command/entity/table/permission/event existed. |
| GET distinguishes OPEN from RESOLVED | Missing | Base summary counted every anomaly and exposed no resolution projection. |

## Base security and release audit

| Area | Base result | Evidence / correction |
| --- | --- | --- |
| Tenant isolation and authorization | Implemented except final resolution capability | Existing repositories use validated `business_id`; this task adds tenant-safe resolution lookup and OWNER/ADMIN-only authority. |
| Supabase JWT validation | Implemented | Asymmetric JWKS verification checks algorithm, issuer, audience, expiry and subject; development identity is excluded from deployed environments. |
| Financial idempotency and concurrency | Implemented for existing commands | Business-scoped command keys and row locks exist; resolution reuses them and adds one-resolution uniqueness. |
| No float money / evidence is not funds | Implemented | Financial amounts use `Decimal`/`NUMERIC`; evidence, review and anomaly resolution never confirm funds. |
| Object storage controls | Implemented | Private tenant keys, bounded size, MIME/signature and SHA validation. |
| Outbox reliability | Implemented | PostgreSQL source, `FOR UPDATE SKIP LOCKED`, stable event IDs and retry metadata. |
| Startup migration safety | Blocker | The beta entrypoint assumed the database was already at head and could start newer code against an older schema. |
| Runtime least privilege / supervision | Partial | The root beta image installed retired Tesseract packages and did not fail the container when either API or outbox stopped independently. |
| Destructive financial deletion | No public destructive command found | Financial facts use append/compensating commands; resolution receives an additional database mutation guard. |
| Membership history and workflow boundaries | Implemented | Memberships use ACTIVE/INACTIVE; workflow permissions only remove capabilities. DIGITAL_ONLY must not gain Shift resolution. |
| Release documentation | Stale/contradictory | Historical migration/OCR/deployment observations were presented alongside current instructions without a reliable boundary. |

## Implemented VS03-003 contract

- Resolution is a separate append-only record. The anomaly, reconciliation run and all source
  financial facts remain unchanged.
- One final resolution is permitted per anomaly and enforced by PostgreSQL uniqueness plus the
  locked anomaly serialization point.
- `reason` is trimmed and must contain **3–500 characters** after trimming. The same rule is
  enforced by Pydantic, the application command, PostgreSQL, OpenAPI and the API contract.
- OWNER and ADMIN receive `resolve_reconciliation_anomaly`; WORKER does not. The capability is
  excluded from DIGITAL_ONLY because it belongs to physical Shift reconciliation.
- Same idempotency key and normalized request replays the exact successful response; changed
  request conflicts; another key after final resolution produces a domain conflict.
- `RESOLVED` means human-reviewed and documented. It does not confirm funds, change Payment/Sale,
  alter CashClose, remove a difference, or suppress a fresh anomaly in a later run.
- Resolution, `RECONCILIATION_ANOMALY_RESOLVED`, `reconciliation.anomaly_resolved` and the completed
  idempotency response commit in one transaction.

## Other blockers corrected

- `0019_review_extraction_binding` repairs a legacy weak evidence-review/extraction binding while
  leaving already-correct fresh schemas unchanged.
- Beta startup blocks on `alembic upgrade head` before API/outbox start.
- The beta runtime is non-root, omits retired Tesseract packages, supervises API and outbox as one
  deployable unit, and waits for both during graceful shutdown.
- Backend/release documentation distinguishes historical observations from repository-authoritative
  topology and does not claim an unverified live rollout.

## Gate record

To be filled with the exact final commands and results after the reconciled PR head is validated.

## Explicit POST-MVP / not implemented

- Live Render, Supabase and Firebase state, secrets and deployed revisions are not inferred from
  repository files and require operational verification after merge.
- Angular UI wiring for the resolution command remains outside this backend task; `apps/web/**`
  is intentionally untouched.
- Dormant historical Tesseract modules/tests remain for compatibility, but no production
  entrypoint invokes them and the beta runtime image no longer installs Tesseract.
- Independently scaled API and outbox services are a post-beta reliability improvement.
- Open Finance, SUNAT, banking settlement, Android notification listeners and LLM features remain
  out of scope.
