# ADR-012 — OCR.space edge extraction gateway

Status: Accepted.

## Context

Qadra needs an online OCR path for payment evidence that is more accurate than the browser-local
advisory pass in ADR-011 and does not depend on the Render-hosted API being warm. The browser must
not hold the provider credential, and the Free API tier rejects payloads above 1 MB.

## Decision

Add a Supabase Edge Function, `receipt-ocr`, as the only online OCR entry point.

- The path is browser to Edge Function to OCR.space and back. Render is not a proxy for OCR.
- The OCR.space key lives only in the Supabase secret `OCRSPACE_API_KEY` and travels only as the
  upstream `apikey` header.
- Engine 2 is the single configured engine, with `language=spa`, `isOverlayRequired=true`,
  `detectOrientation=true`, `isTable=true`, `scale=false`. Engine 3 is never called as an automatic
  fallback and the gateway does not retry, so one capture costs one Free API call.
- The response is narrowed to the Qadra contract in `docs/api/RECEIPT-OCR-CONTRACT.md`. Provider
  overlay grouping, searchable-PDF links and diagnostics are dropped.
- The function is OCR only. Payment-method recognition, amounts, operation codes and reconciliation
  stay in the existing extraction and reconciliation modules.
- Uploads are capped at 900 KiB and restricted to real JPEG/PNG bytes, so the browser must send a
  derived image and convert WebP captures before upload.
- The caller is resolved against Supabase Auth in addition to the platform `verify_jwt` gate.
- No dependency is added. The function uses only Web platform APIs and `Deno.serve`, and verifies
  sessions through the Supabase Auth REST endpoint instead of bundling a client library.

## Alternatives considered

Proxying through FastAPI on Render was rejected: it adds a cold-start hop and a second place that
holds the provider key without adding control. Continuing with server-side Tesseract for the online
path was rejected for the accuracy and latency reasons already recorded in ADR-011.

## Consequences

Online OCR now depends on a third-party service and its Free-tier quota, so callers must handle
`provider_error` and `provider_timeout`. Images leave the Supabase edge network for OCR.space, which
is acceptable because the payload is a payment receipt capture the user is already uploading, and
because nothing is persisted by the gateway. Image size discipline moves to the browser, which must
downscale and recompress before calling the gateway.

## Location and tooling

The function lives in `infra/supabase/functions/receipt-ocr`, which keeps deployment assets under
the canonical `infra/` root instead of introducing a new top-level folder. Its logic modules are
runtime-agnostic and are covered by `pnpm run typecheck:functions` and `pnpm run test:functions`;
`index.ts` is the only Deno-specific file.
