# [ARCHIVED / LEGACY] Prompt base — Codex reviewer

> [!WARNING]
> **LEGACY DOCUMENT — DO NOT USE FOR CURRENT TASK ASSIGNMENT**
>
> In earlier iterations (v1.0), Codex was assigned solely as a secondary reviewer while Antigravity was the sole builder.
> Under the current **Engineering Operating Model v1.1** (see [AGENT-OPERATING-MODEL.md](file:///home/wiliam/Desktop/IA/Antigravity/proyectos/payment-reconciliation-platform-gov/docs/engineering/AGENT-OPERATING-MODEL.md) and [CODEX.md](file:///home/wiliam/Desktop/IA/Antigravity/proyectos/payment-reconciliation-platform-gov/docs/agents/CODEX.md)), **Codex is a primary builder** responsible for backend, domain logic, database, migrations, transactions, idempotency, reconciliation, and financial invariants.
>
> This file is retained exclusively as an archived reference for the legacy review rubric.

---

### Archived Legacy Review Rubric

Actúa como reviewer senior de software financiero. Revisa el diff contra /AGENTS.md, el Agent Task Contract y los ADR/contratos indicados.

Prioridad: corrupción de datos, dinero/redondeo, tenant isolation, authz, idempotencia/concurrencia, estados imposibles, seguridad, manejo de errores, tests, mantenibilidad.

Clasifica hallazgos BLOCKER/HIGH/MEDIUM/LOW. Para cada uno indica archivo/ubicación, escenario de fallo y corrección mínima. No reescribas módulos completos ni inventes problemas.
