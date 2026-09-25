# Qadra — Estado de gestión del negocio

Fecha de revisión: 2026-09-25.

Este documento describe únicamente capacidades implementadas en el código integrado. No define precios, proveedor de cobro ni políticas comerciales futuras.

## Contexto y entrada

- La sesión autenticada resuelve el contexto de negocio antes de habilitar la operación.
- Cero negocios conduce a onboarding; uno selecciona directamente; varios permiten seleccionar el negocio activo.
- El cambio de negocio invalida o recarga estado dependiente del tenant, incluido plan e identidad.
- Los permisos se derivan de Membership y rol; los entitlements del plan no sustituyen RBAC ni aislamiento multi-tenant.

## Gestión administrativa

- Business: creación, lectura y actualización segura de nombre, zona horaria y modo operativo. No existe hard delete genérico.
- Branch: creación, lectura y lifecycle administrativo con actualización y estado activo/inactivo según las operaciones implementadas.
- Register: creación, lectura y lifecycle administrativo con actualización y estado activo/inactivo según las operaciones implementadas.
- Team: invitaciones, aceptación/revocación y gestión de miembros/roles; OWNER permanece protegido y no se usa hard delete como lifecycle normal.
- Las operaciones administrativas relevantes producen auditoría donde el módulo la define.

## Identidad del negocio
- `BusinessBranding` mantiene la identidad visual del negocio separada del núcleo financiero y de la marca global Qadra.
- Permite nombre visible, color primario, color secundario, texto corto para documentos y logo.
- El logo usa storage mediante un flujo de upload/finalización; no se almacena como base64 o blob en PostgreSQL.
- Los formatos admitidos se limitan a raster seguros definidos por el módulo; no se acepta CSS/HTML arbitrario.
- OWNER y ADMIN pueden gestionar identidad mediante `manage_business_settings`; WORKER no.
- Los colores del negocio no tematizan automáticamente shell, login ni dashboard.

## Plan, suscripción y entitlements

- `Plan` representa el catálogo global y `BusinessSubscription` la asignación tenant-scoped de un negocio.
- `PlanEntitlement` modela capacidades booleanas o límites tipados; la resolución se centraliza en servicios de capabilities.
- OWNER puede ver y posee el permiso futuro de gestión; ADMIN puede ver el resumen; WORKER no tiene acceso al módulo.
- No existe checkout, procesamiento de tarjetas, renovación automática ni proveedor de billing integrado.
- No se inventan precios, fechas de cobro, límites comerciales ni nombres de planes ausentes de los datos reales.
- La UI `Mi plan` presenta únicamente suscripción, estado, capacidades y uso/límites que existan realmente.

## Rutas de gestión

- `/settings`: datos generales del negocio para roles con `manage_business`.
- `/settings/identity`: identidad del negocio con `manage_business_settings`.
- `/settings/plan`: plan/suscripción con `view_subscription`.
- `/team`, `/branches` y `/registers` conservan sus rutas funcionales existentes.
- `/business-identity` y `/plan` redirigen a sus destinos dentro de settings para compatibilidad.

## Invariantes financieras preservadas

- Ventas, pagos, evidencias, movimientos de caja y cierres no reciben CRUD genérico destructivo.
- Las correcciones financieras continúan dependiendo de comandos/lifecycles explícitos y auditables.
- Ningún entitlement nuevo bloquea ventas, pagos o cierres mediante límites comerciales inventados.

## Migraciones

La cadena vigente es lineal:

`0014_guard_search_path -> 0015_business_branding -> 0016_plan_subscriptions -> 0017_capture_v2_payment_workflow -> 0018_reconciliation_anomaly_resolutions -> 0019_review_extraction_binding -> 0020_harden_resolution_trigger_search_path -> 0021_production_index_hardening -> 0022_external_pos_sales -> 0023_external_pos_fk_indexes`

`alembic heads` devuelve únicamente `0023_external_pos_fk_indexes`.

## Decisiones comerciales aún pendientes

Antes de implementar facturación real deben definirse explícitamente proveedor de billing, catálogo/precios, ciclo de cobro, moneda de facturación, impuestos y política de cancelación/cambio de plan. Esas decisiones no están simuladas en el código actual.
