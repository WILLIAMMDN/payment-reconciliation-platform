# Qadra Capture V2 Backend API Contract

Status: implemented additive contract. This document supersedes older statements that every
Payment must have a Sale allocation, while preserving the existing Sale-linked command.

## Payment model

`Payment` remains the single financial declaration. `PaymentAllocation` remains the immutable
association to a Qadra `Sale`:

- `source=QADRA_SALE`: `shift_id` and one full `allocation` are required. The existing
  `POST /api/v1/payments` command still derives and locks the Sale's open Shift.
- `source=QUICK_CAPTURE`: digital method only, `client_capture_id` required, `shift_id=null`, and
  `allocation=null`. It is a valid digital financial declaration without fabricating a Sale or
  cash Shift.
- `source=EXTERNAL_SYSTEM`: reserved in persistence and read DTOs. No ingestion endpoint is
  exposed in this slice.

All money is an exact two-decimal JSON string and PostgreSQL `NUMERIC(18,2)`. Every Payment starts
with `verification_status=RECORDED`; evidence processing never changes that into bank confirmation.
`CONFIRMED_DUPLICATE` Payments are excluded from digital summary totals.

## Create standalone digital declaration

`POST /api/v1/payments/quick-capture`

Headers: authenticated identity, `X-Business-Id`, and required `Idempotency-Key`.
Authorization: `create_digital_payment` from the active Membership. `workflow_mode` is not consulted
for authorization.

Request:

```json
{
  "client_capture_id": "c49422de-790b-47f5-a15e-02eeffd1c09c",
  "method": "YAPE",
  "amount": "18.50",
  "currency": "PEN",
  "occurred_at": "2026-09-15T15:30:00-05:00"
}
```

`method` is `YAPE`, `PLIN`, or `BANK_TRANSFER`; `CASH` returns
`422 standalone_cash_not_allowed`. `occurred_at` must include a timezone offset. Currency must
match the active Business.

Response: `201 PaymentRead`. For this path `source=QUICK_CAPTURE`, `shift_id=null`,
`allocation=null`, and `client_capture_id` echoes the stable client UUID. The response also contains
`evidence_status` and `evidence_count`.

An identical retry with the same `Idempotency-Key` replays the stored result. A changed payload with
that key returns `409 idempotency_conflict`. A retry with a different key but the same compatible
`client_capture_id` converges on the existing Payment; incompatible reuse returns
`409 client_capture_conflict`. No path creates a second financial fact.

## Read payments and capture detail

- `GET /api/v1/payments?source=QUICK_CAPTURE&method=YAPE&limit=50&offset=0`
- `GET /api/v1/payments/{payment_id}`
- Existing evidence, extraction, review, secure view, and duplicate-candidate endpoints remain under
  `/api/v1/payments/{payment_id}/...` and work for either source.

`PaymentRead` fields are:

`id`, `business_id`, nullable `shift_id`, `created_by_user_id`, `method`, exact `amount`, `currency`,
`verification_status`, `duplicate_status`, `source`, nullable `client_capture_id`, `occurred_at`,
`created_at`, nullable `allocation`, `evidence_status`, and `evidence_count`.

Payment-level `evidence_status` is a read projection, not a bank state:

- `PENDING_UPLOAD`: no finalized evidence;
- `UPLOADED`: evidence is durably finalized in private storage;
- `PROCESSING`: an asynchronous extraction is actively processing;
- `EXTRACTED`: normalized extraction exists;
- `NEEDS_REVIEW`: an evidence extraction failed;
- `REVIEWED`: at least one evidence has an accepted human review.

## Digital reconciliation summary

`GET /api/v1/payments/digital-summary?period_start=<RFC3339>&period_end=<RFC3339>`

Authorization: `view_payment`. Both bounds require offsets, the interval is half-open
`[period_start, period_end)`, and it may not exceed 366 days.

The response returns exact `total_amount` and `count`, stable `by_method` entries for Yape, Plin and
bank transfer, Business-timezone `by_day` entries, and Payment-level exception counts:
`pending_evidence`, `processing_evidence`, `needs_review`, and `possible_duplicates`.

Only digital `RECORDED` Payments in the active Business/currency are included. Each Payment is
counted once regardless of evidence, extraction, review, or duplicate-candidate row count.
`CONFIRMED_DUPLICATE` is excluded. This period projection includes both Sale-linked and standalone
declarations. Shift cash position/close continues to sum only fully allocated `CASH` Payments and is
unchanged by this endpoint.

## Business workflow mode

Business create accepts optional `workflow_mode` (`FULL` default, or `DIGITAL_ONLY`). Business list,
create, current, and update responses expose it. `PATCH /api/v1/businesses/current` changes it through
the existing audited Business administration lifecycle. It is independent of `operating_mode`,
Membership role, RBAC permissions, and plan entitlements.
