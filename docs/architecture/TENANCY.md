# Multi-tenancy v1

Modelo: shared database, shared schema, tenant_id obligatorio en tablas de negocio.

Reglas:
- Unique constraints compuestos con tenant_id donde corresponda.
- Toda query de dominio filtra tenant.
- Jobs asíncronos transportan tenant_id validado.
- Auditoría conserva tenant_id.
- platform_admin usa rutas/contexto separado.
- Preparar posibilidad de PostgreSQL RLS como hardening posterior; no depender sólo de RLS para lógica de autorización.
