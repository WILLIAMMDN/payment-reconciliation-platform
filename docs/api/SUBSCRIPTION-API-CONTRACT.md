# Subscription API contract

Status: implemented read-only SaaS plan foundation. No billing provider is configured.

## Security and tenant context

Both endpoints require an authenticated user, an active Business membership validated from
`X-Business-Id`, and `view_subscription`.

| Role | `view_subscription` | `manage_subscription` |
| :--- | :---: | :---: |
| `OWNER` | ALLOW | ALLOW (reserved; no endpoint yet) |
| `ADMIN` | ALLOW | DENY |
| `WORKER` | DENY | DENY |

`manage_subscription` records future ownership authority only. It does not currently expose
an assignment, checkout, billing or catalog mutation.

## `GET /api/v1/subscription/current`

Returns the current assignment for the validated Business. A Business without an assignment
returns `200` with `subscription: null` and an empty `capabilities` array; this is not a 404
and no fallback plan is invented.

The response includes:

- `business_id`
- nullable `subscription` with internal status, timestamps and real plan catalog data
- resolved `capabilities` with semantic key, typed value, availability and nullable usage
- `billing_management_configured: false`

`usage` is null until an authoritative metric source exists. An inactive linked plan remains
in the response but every resolved capability is unavailable.

## `GET /api/v1/subscription/plans`

Returns global plans where both `is_visible` and `is_active` are true, ordered by configured
sort order and name. An empty array is a valid response. The endpoint does not synthesize a
beta plan and exposes no prices.

## Errors

- Missing/invalid identity: authentication error from the canonical identity boundary.
- No active membership in the requested Business: `403 business_access_denied`.
- Active `WORKER` membership: `403 permission_denied`.

## Explicitly absent mutations

There is no `POST`, `PUT`, `PATCH`, or `DELETE` subscription endpoint. A future mutation must
first define a secure billing/provider or platform-administration boundary, idempotency where
required, OWNER management policy, and transactional audit with actor and before/after.
