# ADR-012 — Retire OCR from the Render runtime

Status: Accepted.

## Context

The historical evidence pipeline emitted `evidence.uploaded`, dispatched it through
Redis, downloaded the image in a Render worker, and ran local Tesseract. The beta
container also installed English and Spanish trained-data packages and started the
OCR consumer beside the API. Although asynchronous at the HTTP boundary, this made
Render responsible for image transfer, OCR CPU/memory, and a polling-oriented result
experience.

## Decision

Render is no longer an OCR execution environment.

- Evidence finalization persists the evidence and append-only audit record but does
  not emit `evidence.uploaded` or start extraction.
- Production and local worker images contain no Tesseract executable or trained data.
- The worker command surface contains only the generic transactional outbox
  dispatcher. There is no OCR consumer runtime or Compose service.
- Online OCR belongs behind a Supabase Edge Function that integrates with OCR.space.
  That integration is delivered separately and must remain non-authoritative for
  funds confirmation.
- Payment and Sale creation never depend on OCR completion. Evidence remains usable
  immediately after finalization, without mandatory polling.

Supabase Edge Functions are an appropriate boundary for authenticated, low-latency
third-party API orchestration. They should remain short-lived and idempotent, with
credentials stored as project secrets:
https://supabase.com/docs/guides/functions

## Compatibility

No extraction or evidence tables, columns, states, audit records, or migrations are
removed. The normalized extraction read endpoint remains available for historical
records. Existing `PROCESSING`, `EXTRACTED`, `FAILED`, and `REVIEWED` rows remain
readable; the Render runtime simply stops producing new OCR transitions.

The legacy Python processor and adapters remain source-compatible for historical
tests and rollback analysis, but they are unreachable from the worker CLI and are not
imported by the production worker composition root.

## Consequences

Render retains JSON/business logic, database work, storage metadata/integrity checks,
audit, reconciliation, and generic outbox delivery. Evidence finalization still
performs a bounded streaming SHA-256 verification of the uploaded object; this reads
opaque bytes but does not decode, resize, preprocess, or OCR pixels, and preserves the
existing immutability guarantee.

Until the separate Edge Function integration persists normalized results, newly
finalized evidence remains `UPLOADED`. This does not block recording or completing a
Sale or Payment.
