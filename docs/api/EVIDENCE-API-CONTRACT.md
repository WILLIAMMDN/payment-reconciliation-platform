# Evidence, Digital Payment & OCR API Contract — Vertical Slice 02

Status: VS02-001 ingestion contract extended by VS02-002 asynchronous extraction.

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
Vocabulary: `NONE`, `POSSIBLE_DUPLICATE`, `CONFIRMED_DUPLICATE`, `RESOLVED_NOT_DUPLICATE`. Automated duplicate detection logic is deferred to subsequent VS02 slices.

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
       │                                  │    - Outbox: evidence.uploaded     │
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
- Returns evidence belonging to the Payment and active Business, ordered by creation.
- A missing or cross-Business Payment returns `404 payment_not_found` without an existence leak.
- Evidence status follows `UPLOADED → PROCESSING → EXTRACTED | FAILED` in this slice.

### 3.5 Read Normalized Extraction

- **Path**: `GET /api/v1/payments/{payment_id}/evidence/{evidence_id}/extraction`
- **Headers**: `X-Business-Id` (validated membership context)
- A missing/cross-Business Payment or evidence returns a tenant-safe `404`.
- If no durable extraction exists yet, returns `404 extraction_not_found`.
- Response fields are `evidence_id`, `status`, `engine`, `engine_version`, `fields`,
  `overall_confidence`, `error_code`, `created_at`, and `completed_at`.
- `fields` contains `payment_method`, `amount`, `currency`, `operation_code`,
  `recipient`, and `occurred_at`. A detected field is `{value, confidence}`; an
  undetected field is `null`. Monetary values are exact decimal strings.
- Raw OCR text, object credentials, and presigned write URLs are never returned.

---

## 4. Storage & Tenant Isolation

- **Bucket**: Private bucket (`payment-evidence`). Never public.
- **Key naming**: Staging keys follow `business/{business_id}/payments/{payment_id}/staging/{object_id}`. Final immutable keys deterministically follow `business/{business_id}/payments/{payment_id}/evidence/{object_id}` with the same `object_id`. Never includes customer name, phone number, operation reference, or monetary amount.
- **Database Constraints**: `payment_evidence` enforces `UNIQUE(business_id, storage_key)` (no unique constraint on `payment_id`).
- **Tenant scoping**: Storage keys referencing other businesses are rejected with `422 invalid_storage_key` or `404`. Cross-tenant payments are rejected with `404 payment_not_found` without leaking tenant existence.

---

## 5. Transactional Integrity, Audit & Outbox

When evidence finalization succeeds:
1. One database transaction commits:
   - `PaymentEvidence` row inserted with status `UPLOADED`;
   - `AuditEventRecord` persisted with action `PAYMENT_EVIDENCE_UPLOADED`;
   - `OutboxEventRecord` persisted with event type `evidence.uploaded`;
   - Idempotency key completed with status `201` and response snapshot.
2. **Outbox Payload**:
```json
{
  "evidence_id": "018f01b5-fbbb-780a-80ba-45bb21b758d1",
  "payment_id": "018f01b5-d2f5-780a-80ba-45bb21b758d9",
  "business_id": "018f01b5-5fc8-7d9d-a062-4e1ed10de327",
  "storage_key": "business/018f01b5-5fc8-7d9d-a062-4e1ed10de327/payments/018f01b5-d2f5-780a-80ba-45bb21b758d9/evidence/018f01b5-faaa-780a-80ba-45bb21b758d0"
}
```
*Guarantees*: No binary content, base64 data, or temporary presigned URLs are written to the database, audit log, or outbox.

---

## 6. Asynchronous OCR and Normalization

The outbox dispatcher publishes `evidence.uploaded` to `recon:events`. A separate
Redis consumer group, `recon:ocr`, durably moves evidence through
`UPLOADED → PROCESSING → EXTRACTED | FAILED`. It reads only the immutable final
`storage_key`, downloads with server-side credentials, and verifies SHA-256 again
before invoking local Tesseract with `spa+eng`.

One `payment_evidence_extractions` row is permitted per evidence. Redis delivery
is at-least-once; row locking and the database unique constraint make redelivery
idempotent. Pending messages are recovered with `XAUTOCLAIM`, and `XACK` occurs
only after a terminal commit or safe terminal-state observation.

Successful and permanent failed results produce `extraction.completed` with only
`business_id`, `payment_id`, `evidence_id`, `extraction_id`, and `status`. Raw OCR
text never enters Redis/outbox. OCR updates evidence analysis state only: Payment
remains `RECORDED`; neither OCR nor normalized fields confirm funds.
