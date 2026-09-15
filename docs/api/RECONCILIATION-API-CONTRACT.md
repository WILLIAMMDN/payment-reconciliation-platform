# Reconciliation & Anomaly Detection API Contract — Vertical Slice 03

Status: IMPLEMENTED for VS03-001 foundation.

Capture V2 adds period-based digital reconciliation at
`GET /api/v1/payments/digital-summary`; see
[`CAPTURE-V2-API-CONTRACT.md`](CAPTURE-V2-API-CONTRACT.md). Shiftless `QUICK_CAPTURE`
Payments are intentionally absent from physical cash closing and are not classified as
`PAYMENT_WITHOUT_SALE` in a Shift snapshot.

This contract defines the public HTTP boundary for Shift-level reconciliation snapshots and explainable anomaly reads. In accordance with platform financial invariants, reconciliation is an observation and detection engine: **reconciliation snapshots and anomalies never mutate source financial facts, confirm funds, or alter cash close calculations**.

---

## 1. Architectural & Domain Principles

### 1.1 Snapshot Isolation & Non-Causality
- **Immutable Snapshots**: Each reconciliation execution creates a new, immutable `reconciliation_runs` record and a frozen collection of `reconciliation_anomalies`.
- **Append-Preserved**: Previous runs and anomalies are never overwritten or deleted.
- **Observation Only**: Running reconciliation does not alter Sale status (`RECORDED`), Payment verification status (`RECORDED`), Payment duplicate status (`NONE`, `POSSIBLE_DUPLICATE`, etc.), or Shift status (`OPEN`, `CLOSED`).
- **Read-Time Non-Recalculation**: `GET /api/v1/shifts/{shift_id}/reconciliation/latest` and `GET /api/v1/shifts/{shift_id}/anomalies` read strictly from the latest completed run snapshot and never recalculate dynamically.

### 1.2 Multi-Tenancy & Authorization
- Every endpoint requires authentication and the active tenant selector header `X-Business-Id`.
- Access requires the canonical permission `view_shift` granted to the authenticated actor within the active business.
- Strict multi-tenant isolation: Cross-tenant access to shifts or reconciliation data returns `404 Not Found` with detail `shift_not_found` or `reconciliation_not_found`, preventing tenant existence leakage.

### 1.3 Exact Monetary Values
- All monetary amounts in reconciliation schemas (`expected_amount`, `observed_amount`, `cash_close_difference`) are serialized as exact strings with four fractional digits:
  ```text
  ^-?[0-9]+\.[0-9]{4}$
  ```
  Example: `"150.0000"`, `"-10.0000"`, `"0.0000"`.
- Floating-point numbers are strictly forbidden.

### 1.4 Authoritative Evidence Precedence
When comparing declared payment data against digital evidence, the detector resolves values strictly in order of precedence:
1. **Latest Human Review**: `effective_fields` from the latest review event take highest precedence.
2. **Normalized OCR Extraction**: Authoritative fields extracted by OCR worker (`fields`) are used if no human review exists.
3. **Missing or UNKNOWN**: If a field is `UNKNOWN` or null, it is ignored (no false mismatch anomalies are emitted; raw OCR text is never trusted).

---

## 2. Supported Anomaly Vocabulary

| Anomaly Type | Description | Trigger Condition |
| :--- | :--- | :--- |
| `SALE_WITHOUT_PAYMENT` | Sale without complete payment allocation | Sale has allocated amount < total amount |
| `PAYMENT_WITHOUT_SALE` | Shift-associated Payment without sale allocation | Inconsistent Payment inside the reconciled Shift; shiftless `QUICK_CAPTURE` is outside this rule |
| `POSSIBLE_DUPLICATE_PAYMENT` | Payment suspected of duplicate | `duplicate_status == 'POSSIBLE_DUPLICATE'` or active candidate |
| `CONFIRMED_DUPLICATE_PAYMENT` | Payment confirmed duplicate | `duplicate_status == 'CONFIRMED_DUPLICATE'` |
| `PAYMENT_AMOUNT_MISMATCH` | Evidence amount differs from declared payment | Authoritative evidence amount != Payment amount |
| `DECLARED_METHOD_MISMATCH` | Evidence method differs from declared payment | Authoritative evidence method != Payment method |

> **Note on `PAYMENT_WITHOUT_SALE`**: The public API command `POST /api/v1/payments` atomically requires a valid `sale_id` and creates a matching `PaymentAllocation`. Therefore, payments without sales cannot be created via the public API, but the detector preserves this check for snapshot integrity and invariant defense.

---

## 3. Endpoints

### 3.1 Run Shift Reconciliation

Executes an atomic snapshot analysis of the shift, persists a new `reconciliation_runs` record, persists all detected anomalies, and records outbox and audit events.

- **Method**: `POST`
- **Path**: `/api/v1/shifts/{shift_id}/reconciliation`
- **Headers**:
  - `X-Business-Id: {uuid}` (Required)
  - `Idempotency-Key: {string}` (Required)
- **Parameters**:
  - `shift_id` (Path, UUID, Required)
- **Request Body**: None

#### Idempotency Behavior
- **Concurrent Requests (Same Key)**: Serialized via PostgreSQL row locks; the second request waits for the first to complete and returns the exact same `201 Created` response.
- **Subsequent Requests (Same Key)**: Returns the cached `201 Created` response without re-executing.
- **Concurrent Requests (Different Keys)**: Serialized on the `shifts` row lock, executing sequentially and generating independent immutable runs.

#### Response: `201 Created`
```json
{
  "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "business_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
  "shift_id": "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22",
  "status": "COMPLETED",
  "started_at": "2026-09-10T20:00:00Z",
  "completed_at": "2026-09-10T20:00:01Z",
  "created_by_user_id": "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33",
  "created_at": "2026-09-10T20:00:01Z",
  "summary": {
    "total_open_anomalies": 2,
    "counts_by_type": {
      "SALE_WITHOUT_PAYMENT": 1,
      "PAYMENT_AMOUNT_MISMATCH": 1,
      "PAYMENT_WITHOUT_SALE": 0,
      "POSSIBLE_DUPLICATE_PAYMENT": 0,
      "CONFIRMED_DUPLICATE_PAYMENT": 0,
      "DECLARED_METHOD_MISMATCH": 0
    },
    "cash_close_difference": null
  }
}
```

---

### 3.2 Get Latest Shift Reconciliation

Retrieves the summary metadata for the latest completed reconciliation run for a given shift.

- **Method**: `GET`
- **Path**: `/api/v1/shifts/{shift_id}/reconciliation/latest`
- **Headers**:
  - `X-Business-Id: {uuid}` (Required)
- **Parameters**:
  - `shift_id` (Path, UUID, Required)

#### Response: `200 OK`
```json
{
  "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "business_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
  "shift_id": "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22",
  "status": "COMPLETED",
  "started_at": "2026-09-10T20:00:00Z",
  "completed_at": "2026-09-10T20:00:01Z",
  "created_by_user_id": "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33",
  "created_at": "2026-09-10T20:00:01Z",
  "summary": {
    "total_open_anomalies": 2,
    "counts_by_type": {
      "SALE_WITHOUT_PAYMENT": 1,
      "PAYMENT_AMOUNT_MISMATCH": 1,
      "PAYMENT_WITHOUT_SALE": 0,
      "POSSIBLE_DUPLICATE_PAYMENT": 0,
      "CONFIRMED_DUPLICATE_PAYMENT": 0,
      "DECLARED_METHOD_MISMATCH": 0
    },
    "cash_close_difference": null
  }
}
```

#### Error Responses
- `404 Not Found`:
  - `shift_not_found`: Shift does not exist or does not belong to active business.
  - `reconciliation_not_found`: Shift exists but no completed reconciliation run has been executed.

---

### 3.3 Get Current Shift Anomalies

Retrieves the anomalies identified during the latest completed reconciliation run for the shift. Never performs a live recalculation.

- **Method**: `GET`
- **Path**: `/api/v1/shifts/{shift_id}/anomalies`
- **Headers**:
  - `X-Business-Id: {uuid}` (Required)
- **Parameters**:
  - `shift_id` (Path, UUID, Required)

#### Response: `200 OK`
```json
{
  "reconciliation_run_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "shift_id": "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22",
  "summary": {
    "total_open_anomalies": 2,
    "counts_by_type": {
      "SALE_WITHOUT_PAYMENT": 1,
      "PAYMENT_AMOUNT_MISMATCH": 1,
      "PAYMENT_WITHOUT_SALE": 0,
      "POSSIBLE_DUPLICATE_PAYMENT": 0,
      "CONFIRMED_DUPLICATE_PAYMENT": 0,
      "DECLARED_METHOD_MISMATCH": 0
    },
    "cash_close_difference": null
  },
  "anomalies": [
    {
      "id": "e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a44",
      "type": "SALE_WITHOUT_PAYMENT",
      "status": "OPEN",
      "sale_id": "f5eebc99-9c0b-4ef8-bb6d-6bb9bd380a55",
      "payment_id": null,
      "related_payment_id": null,
      "expected_amount": "100.0000",
      "observed_amount": "0.0000",
      "currency": "PEN",
      "details": {
        "allocated_amount": "0.0000",
        "sale_total": "100.0000"
      },
      "created_at": "2026-09-10T20:00:01Z"
    },
    {
      "id": "e6eebc99-9c0b-4ef8-bb6d-6bb9bd380a66",
      "type": "PAYMENT_AMOUNT_MISMATCH",
      "status": "OPEN",
      "sale_id": null,
      "payment_id": "d3eebc99-9c0b-4ef8-bb6d-6bb9bd380a77",
      "related_payment_id": null,
      "expected_amount": "50.0000",
      "observed_amount": "40.0000",
      "currency": "PEN",
      "details": {
        "source": "HUMAN_REVIEW",
        "evidence_id": "a1eebc99-9c0b-4ef8-bb6d-6bb9bd380a88"
      },
      "created_at": "2026-09-10T20:00:01Z"
    }
  ]
}
```

#### Error Responses
- `404 Not Found`:
  - `shift_not_found`: Shift does not exist or does not belong to active business.
  - `reconciliation_not_found`: Shift exists but no completed reconciliation run has been executed.
