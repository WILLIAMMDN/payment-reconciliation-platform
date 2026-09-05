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
8. `docs/domain/FINANCIAL-INVARIANTS.md`
9. `docs/architecture/SYSTEM.md`
10. `docs/database/SCHEMA.md`
11. `docs/api/openapi.yaml`
12. ADRs y contratos de tarea según corresponda.

## PostgreSQL local y migrations

La persistencia local usa PostgreSQL 18.6 y expone únicamente el servicio `postgres`:

```bash
docker compose up -d postgres
docker compose ps postgres
```

La API lee `DATABASE_URL` desde el entorno o `.env`. Los valores de desarrollo de
`.env.example` coinciden con los defaults de Compose. El pool async usa 5 conexiones base,
10 conexiones de overflow, timeout de adquisición de 30 segundos, reciclado a los 1800
segundos, `pool_pre_ping` y timeout de conexión de 10 segundos. Todos los parámetros pueden
sobrescribirse con las variables `DATABASE_*` documentadas en `.env.example`.

Desde la raíz, instalar dependencias y aplicar el schema actual:

```bash
uv sync --locked --all-packages
uv run --package recon-api alembic -c apps/api/alembic.ini upgrade head
```

Crear una migration futura después de registrar los modelos del módulo propietario en el
metadata de Alembic:

```bash
uv run --package recon-api alembic -c apps/api/alembic.ini revision --autogenerate -m "description"
```

Revertir una revisión:

```bash
uv run --package recon-api alembic -c apps/api/alembic.ini downgrade -1
```

Los tests HTTP/unitarios no requieren PostgreSQL. La suite de integración DB es opt-in y usa
tablas temporales para transacciones; el test de migrations crea y elimina una base aislada:

```bash
uv run --package recon-api pytest apps/api/tests -m "not integration"
RUN_DATABASE_INTEGRATION_TESTS=1 uv run --package recon-api pytest apps/api/tests/integration -m integration
uv run --package recon-api ruff check apps/api
uv run --package recon-api ruff format --check apps/api
uv run --package recon-api mypy --config-file apps/api/pyproject.toml apps/api/src apps/api/tests
```

## v1.1 engineering control plane
Read `docs/engineering/REPOSITORY-ARCHITECTURE.md`, `GIT-WORKFLOW.md`, `CODE-QUALITY.md` and `AGENT-OPERATING-MODEL.md` before implementation. Agent skills live under `.agent/skills/`. The first executable engineering task is `.agent/tasks/FOUNDATION-001.md`.
