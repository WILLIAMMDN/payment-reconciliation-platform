# Receipt OCR Gateway Contract

Status: Accepted by **OCR-SPACE-001**. See `docs/adr/ADR-013-ocr-space-edge-gateway.md`.

`receipt-ocr` is a Supabase Edge Function that exposes OCR.space engine 2 to the browser. It is a
text-extraction gateway only. It does not classify Yape, Plin or bank receipts, does not read
amounts, and never changes financial state. Evidence analyzed is still not funds confirmed.

```text
browser -> Supabase Edge Function (receipt-ocr) -> OCR.space -> normalized response -> browser
```

The FastAPI service and the worker are not in this path. The OCR.space API key exists only as a
Supabase secret and is never shipped to Angular.

## Endpoint

`POST https://<project-ref>.supabase.co/functions/v1/receipt-ocr`

| Requirement | Value |
| --- | --- |
| `Authorization` | `Bearer <supabase access token>`. Verified by the platform gate and re-resolved against Supabase Auth by the function. |
| `Content-Type` | `multipart/form-data` |
| Image part name | `file` |
| Accepted types | `image/jpeg`, `image/png` |
| Maximum size | 921600 bytes (900 KiB) |

`OPTIONS` is answered for CORS preflight. Every other method returns `405 method_not_allowed`.

### Client responsibilities

- Send a derived image, not the original capture. OCR.space Free rejects payloads above 1 MB, so
  the contract caps the request at 900 KiB and leaves room for multipart framing.
- Convert WebP captures to JPEG or PNG before upload. WebP is rejected with a message that says so.
- The declared MIME type must match the actual bytes; the gateway verifies the JPEG/PNG signature.

## Provider configuration

One request produces exactly one OCR.space call. Engine 3 is never invoked as an automatic
fallback and failed calls are not retried by the gateway.

| Parameter | Value |
| --- | --- |
| `OCREngine` | `2` |
| `language` | `spa` |
| `isOverlayRequired` | `true` |
| `detectOrientation` | `true` |
| `isTable` | `true` |
| `scale` | `false` |

## Success response — `200`

```json
{
  "requestId": "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "engine": "ocr-space-2",
  "parsedText": "Yapeaste S/ 25.00",
  "orientation": 0,
  "words": [{ "text": "Yapeaste", "left": 42, "top": 118, "width": 134, "height": 26 }],
  "processingMs": 873,
  "providerExitCode": 1
}
```

| Field | Meaning |
| --- | --- |
| `requestId` | Gateway-generated UUID. Also returned as the `x-qadra-request-id` header and used as the log correlation key. |
| `engine` | Always `ocr-space-2`. |
| `parsedText` | Concatenated provider text. Unmodified except for joining multiple parsed results with `\n`. |
| `orientation` | Detected text orientation in degrees, from the first parsed result. `0` when the provider reports none. |
| `words` | Flattened overlay words in provider order. Coordinates are provider pixels relative to the uploaded image. Empty-text words are dropped. |
| `processingMs` | Provider-reported `ProcessingTimeInMilliseconds`. It is provider processing time, not gateway round trip. |
| `providerExitCode` | Provider `OCRExitCode`. `1` means fully parsed, `2` means partially parsed. |

Nothing else from OCR.space is forwarded: overlay line grouping, `SearchablePDFURL` and provider
diagnostics are dropped at the gateway.

## Error response

```json
{
  "requestId": "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f",
  "error": { "code": "file_too_large", "message": "The image exceeds 921600 bytes. ..." }
}
```

| HTTP | `code` | Cause |
| --- | --- | --- |
| `400` | `invalid_request` | Not `multipart/form-data`, unreadable body, or missing `file` part. |
| `400` | `empty_file` | The image part has zero bytes. |
| `401` | `unauthorized` | Missing, malformed, expired or revoked Supabase session. |
| `405` | `method_not_allowed` | Method other than `POST` or `OPTIONS`. |
| `413` | `file_too_large` | Image above 921600 bytes. |
| `415` | `unsupported_media_type` | Type outside the allowlist, WebP, or bytes that are not a real JPEG/PNG. |
| `500` | `gateway_misconfigured` | `OCRSPACE_API_KEY` is not set. |
| `502` | `provider_error` | OCR.space was unreachable, returned a non-2xx status, returned an undecodable body, or reported a failing exit code. |
| `504` | `provider_timeout` | OCR.space did not answer within the configured timeout. |

Provider error text is never echoed to the browser. It is written to the gateway log as
operator-only `detail`.

## Secrets and configuration

| Name | Required | Purpose |
| --- | --- | --- |
| `OCRSPACE_API_KEY` | Yes | OCR.space Free API key. Sent only as the upstream `apikey` header. |
| `SUPABASE_URL` | Injected by the platform | Used to resolve the caller at `/auth/v1/user`. |
| `SUPABASE_ANON_KEY` | Injected by the platform | Sent as `apikey` on the auth lookup. |
| `OCRSPACE_TIMEOUT_MS` | No | Upstream timeout. Defaults to 20000, capped at 60000. |
| `OCR_ALLOWED_ORIGINS` | No | Comma-separated CORS allowlist. When unset the function answers `*` and the Supabase JWT gate remains the only guard. |

## Logging

One structured line per request containing `requestId`, `userId`, `mimeType`, `byteLength`,
`status`, `code`, `durationMs`, `providerExitCode` and operator-only `detail`. Image bytes,
extracted text and the API key are never logged.
