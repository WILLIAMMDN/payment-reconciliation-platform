# Team Membership API Contract

Status: Accepted by **TEAM-API-001**.

One authentication account represents one person. Businesses remain separate tenant roots;
membership grants exactly one `OWNER`, `ADMIN`, or `WORKER` role and an `ACTIVE` or `INACTIVE`
authorization status. The creator's `OWNER` membership is immutable. Membership rows are never
physically deleted.

## OWNER management endpoints

All management requests require authentication, `X-Business-Id`, an ACTIVE membership, and the
OWNER-only `manage_members` capability.

| Method and path | Contract |
| --- | --- |
| `POST /api/v1/team/invitations` | Create an `ADMIN` or `WORKER` invitation. Returns the raw token once; default expiry is seven days. |
| `GET /api/v1/team/invitations` | List tenant-scoped invitations without raw tokens. |
| `POST /api/v1/team/invitations/{invitation_id}/revoke` | Revoke a pending invitation without deletion. |
| `GET /api/v1/team/members` | List all tenant memberships, including inactive members. |
| `PATCH /api/v1/team/members/{membership_id}` | Change `ADMIN` ↔ `WORKER` and/or `ACTIVE` ↔ `INACTIVE`. OWNER targets are rejected. |

## Bearer invitation endpoints

`GET /api/v1/invitations/{token}` is public because possession of the cryptographically random
token is its authorization. Because the endpoint is unauthenticated, its response never contains
the full recipient email: it returns `masked_email` (all but the first and last local-part
characters replaced with `***`) alongside `business_id`, `business_name`, `role`, `status`, and
`expires_at`. The full email is compared server-side only after the caller authenticates.

`POST /api/v1/invitations/{token}/accept` additionally requires an authenticated account whose
normalized provider email matches the invitation email. Acceptance atomically creates one ACTIVE
membership and consumes the invitation. A retry by the same account returns the same membership
and never creates a duplicate. The membership response includes `business_id` so the accepting
client can select the newly joined tenant without a second lookup.

Only the SHA-256 token hash is persisted. Audit and outbox payloads exclude the raw token.
Invitation states are `PENDING`, `ACCEPTED`, `REVOKED`, and `EXPIRED`.

## Tenant and denial semantics

- No ACTIVE membership in `X-Business-Id`: `403 business_access_denied`.
- ACTIVE ADMIN/WORKER membership attempting management: `403 permission_denied`.
- Invitation or membership ID outside the validated business: tenant-safe `404`.
- Wrong authenticated invitation email: `403 invitation_email_mismatch`.
- Previewing or accepting an expired or revoked invitation: `410`; accepting an invitation
  already consumed by a different account: `409`.
