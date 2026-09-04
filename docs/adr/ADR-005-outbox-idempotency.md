# ADR-005 — Idempotency + transactional outbox
Status: Accepted.

Mutaciones críticas soportan Idempotency-Key. Eventos internos confiables se persisten en outbox dentro de la misma transacción del agregado.
