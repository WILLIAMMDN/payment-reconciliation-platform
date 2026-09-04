# Code Quality & Delegation Rules

## Goal
Professional separation of concerns without architecture astronautics.

## Mandatory quality gates
Every task runs the relevant subset of:
- format
- lint
- typecheck
- unit tests
- integration tests
- build
- migration-from-empty check
- OpenAPI/contract validation

## No giant files
Agents must not concentrate a feature into one component/service/router file. Split by responsibility, not arbitrary file count.

## No duplicated rules
Financial/domain rules have one authoritative implementation. UI may derive display state but must not reimplement reconciliation formulas.

## Dependency additions
A dependency is allowed only when:
1. it solves a documented need;
2. license is compatible;
3. maintenance/activity is acceptable;
4. built-in/framework capability is insufficient;
5. the task documents why it is added.
For architecture-impacting dependencies, create/update an ADR.

## Error handling
- typed/domain errors internally;
- stable API error envelope;
- no raw stack traces to clients;
- logs include request/correlation ID;
- never log full payment evidence or sensitive PII.

## Security baseline
- tenant context is server-derived;
- authorization checked server-side;
- secrets through environment/secret store;
- evidence private by default;
- signed object URLs short-lived;
- input validation at trust boundaries.

## Performance baseline
Do not optimize blindly. Avoid N+1 queries, unbounded lists, loading evidence binaries through API memory, and synchronous OCR in HTTP requests.
