# Engineering Source of Truth v1

Proyecto: plataforma SaaS peruana de conciliación de pagos y caja para bodegas, boticas y pequeños comercios.

Este repositorio documental congela las decisiones mínimas para comenzar Sprint 0 sin que cada agente vuelva a interpretar el producto desde cero.

Orden recomendado de lectura:
1. `AGENTS.md`
2. `docs/product/PRD.md`
3. `docs/product/MVP.md`
4. `docs/design/SCREEN-MAP.md`
5. `docs/domain/DOMAIN.md`
6. `docs/domain/PAYMENT-STATES.md`
7. `docs/domain/RECONCILIATION.md`
8. `docs/architecture/SYSTEM.md`
9. `docs/database/SCHEMA.md`
10. `docs/api/openapi.yaml`
11. ADRs y contratos de tarea según corresponda.

## v1.1 engineering control plane
Read `docs/engineering/REPOSITORY-ARCHITECTURE.md`, `GIT-WORKFLOW.md`, `CODE-QUALITY.md` and `AGENT-OPERATING-MODEL.md` before implementation. Agent skills live under `.agent/skills/`. The first executable engineering task is `.agent/tasks/FOUNDATION-001.md`.
