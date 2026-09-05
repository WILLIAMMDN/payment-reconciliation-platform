# Multi-tenancy v1

Modelo: shared database, shared schema. `Business` es la raíz de ownership del producto y
`business_id` es obligatorio en sus tablas. "Tenant" describe el aislamiento técnico; no es una
segunda entidad paralela a `Business`.

Reglas:
- Unique constraints compuestos con `business_id` donde corresponda.
- Toda query de dominio filtra el business validado en el contexto del request.
- Jobs asíncronos transportan un `business_id` previamente validado.
- Auditoría conserva `business_id`.
- platform_admin usa rutas/contexto separado.
- El aislamiento inicial se aplica en aplicación mediante membership. Preparar PostgreSQL RLS
  como hardening posterior; no depender sólo de RLS para autorización.
