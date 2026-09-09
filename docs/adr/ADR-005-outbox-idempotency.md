# ADR-005 — Idempotency + transactional outbox

Status: Accepted. Clarified by FIN-SPEC-001 and PAYMENT-SPEC-002.

## Decision

Critical financial commands require an `Idempotency-Key`. For FIN-001 and
FIN-002 this includes creating a Sale, creating a cash Payment together with its
PaymentAllocation, creating or reversing a CashMovement, and closing a
Shift/CashClose.

- The key is an opaque non-empty client value scoped uniquely by Business across
  command types. The existing logical constraint is `UNIQUE(business_id, key)`.
- The server hashes the command identity, target identifier, canonical validated
  payload, and server-derived actor identity. Business is part of the key scope;
  neither Business nor actor is trusted from payload fields.
- Same Business, key, command, target, and payload replay the stored HTTP status
  and body without executing the command again.
- Reusing the key with a different command, target, or payload returns a stable
  conflict and performs no domain mutation.
- Concurrent requests for one key are serialized by the database unique
  constraint and transaction; the loser observes and replays the committed
  result. An in-process cache or Redis lock is not authoritative.
- Financial-command keys do not expire in the MVP. `expires_at` remains null for
  them. A future retention policy requires an explicit ADR update because expiry
  would allow an old retry to create a duplicate financial fact.
- The idempotency record, aggregate mutation, AuditEvent, and required OutboxEvent
  are committed atomically when they belong to the command. Validation and
  authorization failures that occur before the transaction are not replayable
  successes.

Reliable internal events are persisted in the transactional outbox in the same
transaction as their aggregate. Publishing attempts may update outbox delivery
metadata; PostgreSQL remains the source of truth. This clarification does not
expand the outbox event catalog.

Command-specific rules are in
[`docs/domain/FINANCIAL-INVARIANTS.md`](../domain/FINANCIAL-INVARIANTS.md).
