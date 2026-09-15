# Business Branding API Contract

Status: Implemented (`business_branding` module).

`BusinessBranding` is the business's own self-defined visual identity: a display name distinct
from the operating name, a primary/secondary color, a short footer legend for documents, and a
logo. It is a separate aggregate from `Business` (the tenant root) and from the financial core —
nothing here participates in money, reconciliation, or shift/close invariants. Qadra's own visual
identity (shell, navigation, login, dashboard) is never affected by this module; branding only
applies to components explicitly designed to render a business's identity (previews, and future
comprobantes/reportes surfaces).

## Fields

| Field | Type | Notes |
| --- | --- | --- |
| `display_name` | `string?`, ≤200 chars | Only meaningful if different from the business's operating `name`. Blank clears it. |
| `primary_color` | `string?`, `#RRGGBB` | Strict 6-digit hex. No CSS names, functions, alpha, or short form. |
| `secondary_color` | `string?`, `#RRGGBB` | Same validation as `primary_color`. |
| `receipt_footer_text` | `string?`, ≤240 chars | Short legend for future documents (e.g. "Gracias por su preferencia"). Plain text only. |
| `logo` | object? | `{ url, mime_type, size_bytes, uploaded_at }`. `url` is a short-lived signed GET URL, re-issued on every read — never persisted or cached by the client. |

There is no field for arbitrary CSS, HTML, or an external logo URL: `PATCH` schemas use
`extra="forbid"`, so an unknown key is rejected outright rather than silently ignored.

## Endpoints

All endpoints require authentication, `X-Business-Id`, and an ACTIVE membership.

| Method and path | Capability | Contract |
| --- | --- | --- |
| `GET /api/v1/business-branding` | any active role | Returns the active business's identity, defaulting to an all-`null` empty state if never customized. Any role may read it: receipts and reports rendered by a WORKER still need the business's colors/logo/footer. |
| `PATCH /api/v1/business-branding` | `manage_business_settings` | Partial update of `display_name`/`primary_color`/`secondary_color`/`receipt_footer_text`. A field omitted from the body keeps its current value; a field present with `null` explicitly clears it. Never touches the logo. |
| `POST /api/v1/business-branding/logo/upload-intent` | `manage_business_settings` | Presigned `PUT` URL to the branding bucket, scoped to a fresh `staging` object key under the caller's own `business_id`. |
| `POST /api/v1/business-branding/logo` | `manage_business_settings` | Verifies the uploaded object (size, declared MIME, SHA-256, and **real byte signature** — see Security) and promotes it to the immutable final key. |

## Permission

`manage_business_settings` is a new canonical `Permission` (`businesses/domain/permissions.py`).
`OWNER` and `ADMIN` hold it; `WORKER` does not. It is distinct from `manage_members`: managing team
membership and managing business identity are different capabilities, and a future role split
between them must not require redesigning either.

## Storage policy

- Bucket: `business-branding` (`S3_BRANDING_BUCKET`), separate from `payment-evidence`. Private;
  no public read. Provisioning mirrors the payments bucket (CORS restricted to configured web
  origins), but the two adapters are independent code — each module owns its own infrastructure
  layer, per `docs/engineering/REPOSITORY-ARCHITECTURE.md`.
- Key format: `business/{business_id}/branding/{staging|logo}/{object_id}`, generated
  server-side only. Every read/write is re-validated against the caller's own `business_id` before
  any storage call — a key naming another tenant's business is rejected as
  `invalid_logo_storage_key` before it ever reaches storage.
- Only `image/jpeg`, `image/png`, and `image/webp` are accepted. SVG is rejected outright (it can
  carry embedded scripts and is an XSS vector once rendered on a receipt/report/preview).
- Max logo size: 2 MiB.
- **MIME spoofing defense**: the declared `Content-Type` is attacker-controlled at upload time.
  Finalization downloads the object once (already required to compute its SHA-256) and sniffs the
  real magic bytes (PNG/JPEG/WEBP signatures). A mismatch between real bytes and the declared type
  — e.g. an SVG or executable renamed to `image/png` — is rejected as `logo_mime_spoofed` and never
  becomes the business's logo.
- The staging object is not deleted after promotion (mirrors the payments evidence adapter):
  cleanup is deferred to a storage lifecycle policy or background job, which is not yet
  implemented. This is a known, accepted gap — see Risks below.

## Tenant and denial semantics

- No ACTIVE membership in `X-Business-Id`: `403 business_access_denied`.
- ACTIVE role without `manage_business_settings` attempting a mutation: `403 permission_denied`.
- Invalid hex color, oversized/blank text, disallowed MIME, oversized file: `422` with a specific
  `application_code` (`invalid_hex_color`, `display_name_too_long`, `footer_text_too_long`,
  `invalid_logo_mime_type`, `logo_payload_too_large`).
- A storage key naming another business, an already-finalized `logo` key, or a malformed key:
  `422 invalid_logo_storage_key`.
- Every mutation (settings update, logo upload) writes one `AuditEventRecord` with a metadata-only
  before/after snapshot (colors, text, logo storage key/MIME/size/hash) — never raw bytes.

## Consumption by future receipts/reports (not yet implemented)

This module only exposes read/write endpoints and a signed logo URL. No receipt, report, or PDF
renderer currently consumes it. The intended integration point for a future consumer is
`GET /api/v1/business-branding`: a rendering surface fetches it once per render, uses
`primary_color`/`secondary_color` for its own themed elements (never the global Qadra shell
palette), `display_name` in place of the operating name where a document-facing name is wanted,
`receipt_footer_text` as a closing legend, and the signed `logo.url` as an `<img>` source valid for
the presign TTL (`S3_PRESIGN_TTL_SECONDS`, default 900s) — it must not be cached past that window.
On the frontend, `features/business-identity/public-api.ts` exports
`BusinessBrandingApiService` and the mapped `BusinessBranding` domain model for exactly this reuse,
without depending on the settings page itself.

## Known risks / follow-ups

- No storage lifecycle policy exists yet to reclaim orphaned staging objects or superseded logos
  after a replacement upload; both remain in the bucket. Purely a storage-cost/cleanup concern, not
  a security or correctness one (old objects are unreachable via the API once superseded).
- `S3_BRANDING_BUCKET` auto-provisioning depends on `S3_AUTO_PROVISION`/MinIO exactly like the
  existing payments bucket; no new infrastructure or credentials were introduced.
