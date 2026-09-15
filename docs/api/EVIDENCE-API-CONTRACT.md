# Evidence, Digital Payment & OCR API Contract — Vertical Slice 02

Status: VS02-001 ingestion contract extended by VS02-002 historical extraction,
VS02-004 append-only human review, VS02-005 conservative duplicate detection, and
ADR-012 retirement of OCR from the Render runtime.

Capture V2 extends this same evidence pipeline to shiftless standalone digital Payments; see
[`CAPTURE-V2-API-CONTRACT.md`](CAPTURE-V2-API-CONTRACT.md). No storage, finalization, extraction,
review, or duplicate-detection path is duplicated.

This contract defines the public HTTP boundary for digital payment recording, evidence upload intent, and evidence finalization. It guarantees that funds confirmation and OCR extraction remain strictly separate from payment and evidence ingestion (**Financial Invariant: Evidence analyzed != funds confirmed**).

---

## 1. Digital Payment Contract

### 1.1 Supported Methods

The platform extends `POST /api/v1/payments` to accept:
- `CASH`: Physical cash tender (preserves VS01 behavior and formulas).
- `YAPE`: Mobile wallet payment declaration.
- `PLIN`: Mobile wallet payment declaration.
- `BANK_TRANSFER`: Bank wire/transfer payment declaration.

*Deferred*: `CARD`, `OTHER`, cryptocurrency, and Open Finance automated feeds are deferred to future slices.

### 1.2 Verification Status & Financial Invariants

Digital payments are created with:
```json
"verification_status": "RECORDED"
```
**Interpretation**:
The operator recorded that the customer declared or executed a digital payment.
It does **NOT** imply:
- Bank confirmation;
- Yape / Plin network verification;
- Real funds arrival in the business bank account.

**Cash Drawer Isolation**:
Digital payments (`YAPE`, `PLIN`, `BANK_TRANSFER`) do **not** alter `CashPosition.expected_cash` or `CashClose.cash_payments`. Only physical `CASH` contributes to the physical drawer count.

### 1.3 Duplicate Status

Every new digital payment is assigned:
```json
"duplicate_status": "NONE"
```
Vocabulary: `NONE`, `POSSIBLE_DUPLICATE`, `CONFIRMED_DUPLICATE`,
`RESOLVED_NOT_DUPLICATE`. VS02-005 automatic detection produces at most
`POSSIBLE_DUPLICATE`; it never confirms a duplicate or funds.

### 1.4 Single Full Allocation

Like cash, digital payments require:
- Target `sale_id` belonging to an `OPEN` shift;
- `Payment.amount == Sale.total_amount`;
- Matching currencies (`Payment.currency == Sale.currency == Shift.currency == Business.currency`);
- Atomic creation of 1 `Payment` + 1 `PaymentAllocation` (full allocation; no split, partial, or overpayment).

---

## 2. Payment Evidence Ingestion Flow

The platform utilizes a direct presigned upload architecture with storage-level boundary enforcement and server-controlled immutability:
1. Client requests an upload intent; backend generates a payment-bound staging key (`business/{business_id}/payments/{payment_id}/staging/{uuid}`) and a presigned POST policy enforcing `content-length-range: [1, 10485760]`.
2. Client uploads directly to MinIO/S3 using multipart/form-data.
3. Client invokes finalize; backend verifies staging object metadata and streaming SHA-256, promotes the verified object to a deterministic immutable final server key (`business/{business_id}/payments/{payment_id}/evidence/{object_id}`), and preserves the staging object for recovery safety (staging cleanup deferred to lifecycle policies). The client never holds write capability over the final object.

```text
Angular (Web Client)              FastAPI (recon-api)                  MinIO / S3 Storage
       │                                  │                                    │
       │ 1. POST .../upload-intent        │                                    │
       ├─────────────────────────────────>│                                    │
       │    (mime_type, size, source)     │ Generates staging key & POST conds │
       │ 2. 201 Upload Intent             │                                    │
       │<─────────────────────────────────┤                                    │
       │ (storage_key, url, fields)       │                                    │
       │                                  │                                    │
       │ 3. POST direct multipart/form    │                                    │
       ├──────────────────────────────────┼───────────────────────────────────>│
       │    (boundary enforced: <=10MiB)  │                                    │
       │ 4. 204 No Content (complete)     │                                    │
       │<─────────────────────────────────┼────────────────────────────────────┤
       │                                  │                                    │
       │ 5. POST .../evidence (finalize)  │                                    │
       │    (Idempotency-Key, sha256)     │                                    │
       │    (canonical captured_at)       │                                    │
       ├─────────────────────────────────>│                                    │
       │                                  │ 6. HeadObject & Stream SHA-256     │
       │                                  ├───────────────────────────────────>│
       │                                  │<───────────────────────────────────┤
       │                                  │ 7. Copy staging -> final key       │
       │                                  │    (deterministic; cleanup def.)   │
       │                                  ├───────────────────────────────────>│
       │                                  │<───────────────────────────────────┤
       │                                  │ 8. Atomic DB Transaction:          │
       │                                  │    - insert PaymentEvidence        │
       │                                  │    - Audit: PAYMENT_EVIDENCE_UPLOADED
       │                                  │    - complete IdempotencyKey       │
       │ 9. 201 PaymentEvidenceRead       │                                    │
       │<─────────────────────────────────┤                                    │
```

---

## 3. Endpoints Specification

### 3.1 Generalized Payment Recording

- **Path**: `POST /api/v1/payments`
- **Headers**:
  - `X-Business-Id`: UUID (active business context)
  - `Idempotency-Key`: non-empty string
- **Authorization**:
  - `create_cash_payment` if `method == "CASH"`
  - `create_digital_payment` if `method != "CASH"`
- **Request Body** (`PaymentCreate`):
```json
{
  "sale_id": "018f01b5-d2f5-780a-80ba-45bb21b758d8",
  "method": "YAPE",
  "amount": "150.50",
  "currency": "PEN"
}
```
- **Response** (`201 Created`, `PaymentRead`):
```json
{
  "id": "018f01b5-d2f5-780a-80ba-45bb21b758d9",
  "business_id": "018f01b5-5fc8-7d9d-a062-4e1ed10de327",
  "shift_id": "018f01b5-a2db-7cb6-9d62-a6bed3b2d425",
  "created_by_user_id": "018f01b5-7f17-73b2-99df-a8bbd165710a",
  "method": "YAPE",
  "amount": "150.50",
  "currency": "PEN",
  "verification_status": "RECORDED",
  "duplicate_status": "NONE",
  "occurred_at": "2026-09-09T20:00:00Z",
  "created_at": "2026-09-09T20:00:00Z",
  "allocation": {
    "payment_id": "018f01b5-d2f5-780a-80ba-45bb21b758d9",
    "sale_id": "018f01b5-d2f5-780a-80ba-45bb21b758d8",
    "allocated_amount": "150.50",
    "currency": "PEN"
  }
}
```

---

### 3.2 Evidence Upload Intent

- **Path**: `POST /api/v1/payments/{payment_id}/evidence/upload-intent`
- **Headers**:
  - `X-Business-Id`: UUID
- **Authorization**:
  - `create_payment_evidence` (allowed for OWNER, ADMIN, WORKER)
- **Validation**:
  - Payment must exist in active business (cross-business returns `404 payment_not_found`).
  - Payment method must not be `CASH` (`409 evidence_not_allowed_for_cash`).
  - `mime_type` must be in `image/jpeg`, `image/png`, `image/webp` (`422 invalid_mime_type`).
  - `size_bytes` must be `> 0` and `<= 10485760` (10 MiB) (`422 evidence_payload_too_large`).
  - `capture_source` must be `CAMERA` or `FILE`.
- **Request Body** (`EvidenceUploadIntentRequest`):
```json
{
  "mime_type": "image/jpeg",
  "size_bytes": 1048576,
  "capture_source": "CAMERA"
}
```
- **Response** (`201 Created`, `EvidenceUploadIntentResponse`):
```json
{
  "storage_key": "business/018f01b5-5fc8-7d9d-a062-4e1ed10de327/payments/018f01b5-d2f5-780a-80ba-45bb21b758d9/staging/018f01b5-faaa-780a-80ba-45bb21b758d0",
  "upload_url": "http://localhost:9000/payment-evidence",
  "upload_fields": {
    "key": "business/018f01b5-5fc8-7d9d-a062-4e1ed10de327/payments/018f01b5-d2f5-780a-80ba-45bb21b758d9/staging/018f01b5-faaa-780a-80ba-45bb21b758d0",
    "Content-Type": "image/jpeg",
    "policy": "eyJleHBpcmF0aW9uIj...",
    "x-amz-signature": "..."
  },
  "expires_at": "2026-09-09T20:15:00Z",
  "required_headers": {}
}
```
*Note*: No database record is inserted during upload intent. The storage boundary policy enforces `content-length-range: [1, 10485760]`.

---

### 3.3 Finalize Evidence

- **Path**: `POST /api/v1/payments/{payment_id}/evidence`
- **Headers**:
  - `X-Business-Id`: UUID
  - `Idempotency-Key`: non-empty string
- **Authorization**:
  - `create_payment_evidence`
- **Server-Side Verifications**:
  1. Storage key structure must match active business and target payment (`business/{business_id}/payments/{payment_id}/staging/*`);
  2. Target payment must exist in business and be digital;
  3. Staging storage object exists in MinIO/S3;
  4. Content length matches declared `size_bytes` (and `<= 10 MiB`);
  5. Content type matches declared `mime_type`;
  6. Streaming SHA-256 computed over object payload matches declared `sha256`;
  7. Promotion from staging object to server-controlled final immutable deterministic key (`business/{business_id}/payments/{payment_id}/evidence/{object_id}`) with staging cleanup deferred for retry safety.
- **Request Body** (`EvidenceFinalizeRequest`):
```json
{
  "storage_key": "business/018f01b5-5fc8-7d9d-a062-4e1ed10de327/payments/018f01b5-d2f5-780a-80ba-45bb21b758d9/staging/018f01b5-faaa-780a-80ba-45bb21b758d0",
  "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "mime_type": "image/jpeg",
  "size_bytes": 1048576,
  "evidence_type": "PAYMENT_RECEIPT",
  "capture_source": "CAMERA",
  "captured_at": "2026-09-09T20:01:00Z"
}
```
- **Response** (`201 Created`, `PaymentEvidenceRead`):
```json
{
  "id": "018f01b5-fbbb-780a-80ba-45bb21b758d1",
  "business_id": "018f01b5-5fc8-7d9d-a062-4e1ed10de327",
  "payment_id": "018f01b5-d2f5-780a-80ba-45bb21b758d9",
  "storage_key": "business/018f01b5-5fc8-7d9d-a062-4e1ed10de327/payments/018f01b5-d2f5-780a-80ba-45bb21b758d9/evidence/018f01b5-faaa-780a-80ba-45bb21b758d0",
  "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "mime_type": "image/jpeg",
  "size_bytes": 1048576,
  "evidence_type": "PAYMENT_RECEIPT",
  "capture_source": "CAMERA",
  "status": "UPLOADED",
  "captured_at": "2026-09-09T20:01:00Z",
  "created_at": "2026-09-09T20:01:05Z"
}
```

---

### 3.4 List Payment Evidence

- **Path**: `GET /api/v1/payments/{payment_id}/evidence`
- **Headers**: `X-Business-Id` (validated membership context)
- **Authorization**: `view_payment` (allowed for OWNER, ADMIN, WORKER)
- Returns evidence belonging to the Payment and active Business, ordered by creation.
- A missing or cross-Business Payment returns `404 payment_not_found` without an existence leak.
- New evidence returns immediately as `UPLOADED`; Render does not start an OCR
  transition. Historical `PROCESSING`, `EXTRACTED`, `FAILED`, and `REVIEWED` rows
  remain valid and readable.

### 3.5 Read Normalized Extraction

- **Path**: `GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/extraction`
- **Compatibility**: retained for historical normalized extraction records; it is not
  part of the new Sale/Payment/evidence fast-path.
- **Headers**: `X-Business-Id` (validated membership context)
- **Authorization**: `view_payment` (allowed for OWNER, ADMIN, WORKER)
- A missing/cross-Business Payment or evidence returns a tenant-safe `404`.
- If no durable extraction exists yet, returns `404 extraction_not_found`.
- Response fields are `evidence_id`, `status`, `engine`, `engine_version`, `fields`,
  `overall_confidence`, `error_code`, `created_at`, and `completed_at`.
- `engine` is a bounded provider identifier so the endpoint can read both historical
  `tesseract` rows and results from the external online OCR integration.
- `fields` contains `payment_method`, `amount`, `currency`, `operation_code`,
  `recipient`, and `occurred_at`. A detected field is `{value, confidence}`; an
  undetected field is `null`. Monetary values are exact decimal strings.
- Raw OCR text, object credentials, and presigned write URLs are never returned.

### 3.6 Append Human Evidence Review

- **Path**: `POST /api/v1/payments/{payment_id}/evidence/{evidence_id}/reviews`
- **Headers**: `X-Business-Id`, `Idempotency-Key`
- **Authorization**: `review_payment_evidence` through the validated `BusinessContext`
- **Eligibility**: evidence is `EXTRACTED`, or its terminal extraction failed only for
  `OCR_NO_TEXT`, `OCR_TIMEOUT`, `OCR_ENGINE_ERROR`, or `OCR_ENGINE_UNAVAILABLE`.
  Integrity failures return `409 evidence_review_not_allowed`.
- **Request**:

```json
{
  "corrections": {
    "amount": "50.00",
    "recipient": null
  },
  "reason": "Amount and recipient checked against the receipt"
}
```

`corrections` is partial and accepts only `payment_method`, `amount`, `currency`,
`operation_code`, `recipient`, and `occurred_at`. An absent key preserves the prior
effective value; a present `null` explicitly clears it. `amount` is an exact string
matching `^[0-9]+\.[0-9]{2}$`; `payment_method` is `YAPE`, `PLIN`,
`BANK_TRANSFER`, or null; `currency` is `PEN` or null. `CASH`, floats, unknown keys,
HTML markup, control characters, and overlong text fields are rejected.

- **Response**: `201 EvidenceReviewRead`

```json
{
  "review_id": "018f01b5-fccc-780a-80ba-45bb21b758d2",
  "evidence_id": "018f01b5-fbbb-780a-80ba-45bb21b758d1",
  "extraction_id": "018f01b5-fddd-780a-80ba-45bb21b758d3",
  "revision": 1,
  "corrections": {"amount": "50.00", "recipient": null},
  "effective_fields": {
    "payment_method": {"value": "YAPE", "source": "OCR", "ocr_confidence": 94},
    "amount": {"value": "50.00", "source": "HUMAN_REVIEW", "ocr_confidence": 71},
    "currency": {"value": "PEN", "source": "OCR", "ocr_confidence": 88},
    "operation_code": {"value": "OP-123", "source": "OCR", "ocr_confidence": 62},
    "recipient": {"value": null, "source": "HUMAN_REVIEW", "ocr_confidence": 81},
    "occurred_at": {"value": null, "source": "OCR", "ocr_confidence": null}
  },
  "reason": "Amount and recipient checked against the receipt",
  "reviewed_by_user_id": "018f01b5-7f17-73b2-99df-a8bbd165710a",
  "created_at": "2026-09-10T16:00:00Z"
}
```

The server builds the complete effective snapshot from original OCR, the latest review,
and present corrections. Human values do not receive invented confidence; the original
OCR confidence is retained separately. The evidence row is locked while calculating
`MAX(revision) + 1`, and `UNIQUE(evidence_id, revision)` is the final defense.

The same Business, actor, command, evidence, Payment path, corrections, and reason with
the same key replays the exact response. A changed payload with that key returns
`409 idempotency_conflict` and never creates a second revision.

### 3.7 List Human Evidence Reviews

- **Path**: `GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/reviews`
- **Headers**: `X-Business-Id`
- **Authorization**: `review_payment_evidence`
- Returns every immutable `EvidenceReviewRead` in ascending revision order.
- Cross-Business Payment and evidence identifiers return tenant-safe `404` responses.

### 3.8 Secure Evidence View Intent

- **Path**: `POST /api/v1/payments/{payment_id}/evidence/{evidence_id}/view-intent`
- **Headers**: `X-Business-Id`
- **Authorization**: `review_payment_evidence`
- **Response**: `201` with `read_url` and `expires_at`.
- The URL expires after five minutes, is signed only for HTTP `GET`, and targets exactly
  the persisted `PaymentEvidence.storage_key` after validation that it is a tenant- and
  Payment-bound final `evidence` key. Staging keys return
  `409 evidence_view_not_allowed`. The bucket remains private, and the URL is never
  written to the database, audit log, or outbox.

### 3.9 Read Payment

- **Path**: `GET /api/v1/payments/{payment_id}`
- **Headers**: `X-Business-Id` (validated membership context)
- **Authorization**: `view_payment` (allowed for OWNER, ADMIN, WORKER)
- Returns the canonical `PaymentRead`, including current `duplicate_status`, without
  changing `verification_status`.
- A missing or cross-Business Payment returns tenant-safe `404 payment_not_found`.

### 3.10 List Duplicate Candidates

- **Path**: `GET /api/v1/payments/{payment_id}/duplicate-candidates`
- **Headers**: `X-Business-Id` (validated membership context)
- **Authorization**: `view_payment` (allowed for OWNER, ADMIN, WORKER)
- Returns `candidate_id`, `related_payment_id`, explanatory `signals`, `detected_at`,
  and candidate `status` (`ACTIVE` or `SUPERSEDED`).
- A missing or cross-Business Payment returns tenant-safe `404 payment_not_found`.
- The response never includes raw OCR, full operation codes, recipients, images,
  storage credentials, or presigned URLs.

### 3.11 List Payments

- **Path**: `GET /api/v1/payments`
- **Headers**: `X-Business-Id` (validated membership context)
- **Authorization**: `view_payment` (allowed for OWNER, ADMIN, WORKER)
- **Query**: `limit` defaults to `50` and is constrained to `1..100`; `offset`
  defaults to `0` and must be non-negative.
- Returns canonical `PaymentRead` objects newest first. Payment, optional allocation, and evidence
  projection are constrained by the active Business in the database query. Optional `source` and
  `method` query filters support standalone capture history.

---

## 4. Storage & Tenant Isolation

- **Bucket**: Private bucket (`payment-evidence`). Never public.
- **Key naming**: Staging keys follow `business/{business_id}/payments/{payment_id}/staging/{object_id}`. Final immutable keys deterministically follow `business/{business_id}/payments/{payment_id}/evidence/{object_id}` with the same `object_id`. Never includes customer name, phone number, operation reference, or monetary amount.
- **Database Constraints**: `payment_evidence` enforces `UNIQUE(business_id, storage_key)` (no unique constraint on `payment_id`).
- **Tenant scoping**: Storage keys referencing other businesses are rejected with `422 invalid_storage_key` or `404`. Cross-tenant payments are rejected with `404 payment_not_found` without leaking tenant existence.

---

## 5. Transactional Integrity and Audit

When evidence finalization succeeds:
1. One database transaction commits:
   - `PaymentEvidence` row inserted with status `UPLOADED`;
   - `AuditEventRecord` persisted with action `PAYMENT_EVIDENCE_UPLOADED`;
   - Idempotency key completed with status `201` and response snapshot.
2. No `evidence.uploaded` event is emitted and no Render OCR work is enqueued.

*Guarantees*: No binary content, base64 data, or temporary presigned URLs are
written to the database, audit log, or outbox.

---

## 6. Online OCR boundary and historical compatibility

Online OCR belongs behind a Supabase Edge Function that integrates with OCR.space.
That integration is delivered separately from this API/runtime change. Render does
not download evidence for extraction, invoke Tesseract, preprocess images, or consume
an OCR queue.

The existing `payment_evidence_extractions` table and normalized extraction endpoint
remain unchanged so historical results stay readable. Existing evidence states and
review/audit records are not migrated or deleted. New Sale and Payment creation and
evidence finalization do not depend on extraction completion or mandatory polling.

Any external OCR result remains evidence analysis only: Payment stays `RECORDED`, and
neither OCR nor normalized fields confirm funds.

---

## 7. Human Review Transaction

One successful review transaction claims idempotency, locks and validates evidence,
inserts revision `N+1`, changes `PaymentEvidence.status` to `REVIEWED`, appends
`PAYMENT_EVIDENCE_REVIEWED`, appends `evidence.reviewed`, completes idempotency, and
commits. Any failure rolls back every database effect.

The audit `before_json` and `after_json` contain prior/new effective field snapshots and
the evidence, extraction, review, and revision identifiers. The minimal outbox payload
contains only `business_id`, `payment_id`, `evidence_id`, `extraction_id`, `review_id`,
and `revision`. Neither event contains raw OCR text, image bytes, storage credentials,
or presigned URLs. `Payment.verification_status` remains `RECORDED`.

---

## 8. Conservative Duplicate Detection

The detector uses identical tenant-local final SHA-256 as an independent signal. Field
rules use the latest `effective_fields_json` review snapshot when one exists and
otherwise normalized extraction `fields_json`; raw OCR text is never inspected.

Operation-code matching requires the same trimmed/case-normalized non-empty code plus
equal effective payment method, exact decimal amount, and currency. The fallback is
eligible only when both operation codes are absent and additionally requires the same
non-empty recipient and occurred-at timestamps within 90 seconds. Amount alone or
amount plus method never matches.

One ordered Payment pair has one durable candidate. Reevaluation changes its internal
status between `ACTIVE` and `SUPERSEDED` without deleting history. At least one active
candidate can change `Payment.duplicate_status` from `NONE` to `POSSIBLE_DUPLICATE`;
when none remain, an automatically possible status can return to `NONE`. The detector
never overwrites `CONFIRMED_DUPLICATE` or `RESOLVED_NOT_DUPLICATE`.

Every `NONE → POSSIBLE_DUPLICATE` transition appends a `SYSTEM` audit event and a
minimal `payment.possible_duplicate_detected` outbox event containing only Business,
Payment, candidate, and related Payment identifiers. Candidate, Payment status, audit,
and outbox mutations commit or roll back atomically. A Business-scoped PostgreSQL
transaction lock and unique pair constraint make concurrent and repeated deliveries
converge without duplicate candidates, audit events, or outbox events.
