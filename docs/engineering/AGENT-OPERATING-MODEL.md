# Agent Operating Model

## Coordinator
ChatGPT/product architect owns product truth, architecture decisions, task contracts and acceptance criteria.

## Antigravity
Primary implementation lane:
- repository/platform bootstrap
- Angular/NG-ZORRO
- frontend features
- integration plumbing
- repetitive but structured implementation
- infrastructure scripts when assigned

## Codex
Primary implementation lane:
- backend/domain modules
- PostgreSQL/migrations
- transactional logic
- idempotency/outbox
- concurrency-sensitive code
- reconciliation algorithms
- security-sensitive backend behavior

Both agents build production code. Review is secondary/cross-check work, not Codex's only purpose.

## Task protocol
Each task includes:
- Task ID
- objective
- required docs/skills
- allowed paths
- forbidden paths
- in scope
- out of scope
- acceptance criteria
- tests
- Git branch
- expected PR deliverable
- STOP condition

An agent must not continue to a second task without a new contract.

## Ownership collisions
Only one task owns a module/file family at a time. Parallel work must have disjoint write sets or an explicit integration contract.
