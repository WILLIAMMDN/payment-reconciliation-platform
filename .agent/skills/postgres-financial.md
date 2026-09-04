# Skill: PostgreSQL Financial Persistence

- PostgreSQL is source of truth.
- Money: NUMERIC/Decimal, never float.
- Timestamps: TIMESTAMPTZ UTC.
- tenant_id on tenant-owned business data.
- tenant-aware unique constraints and indexes.
- financial rows are not silently deleted.
- explicit reversals/voids.
- migrations reproducible from empty DB.
- test constraints and tenant isolation.
- transactional outbox in same transaction as aggregate mutation when event required.
- do not invent statuses or refund/reversal semantics not documented.
