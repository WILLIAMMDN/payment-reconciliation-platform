# Screen Map v1

## Acceso / onboarding
- Login
- Recuperar acceso
- Crear negocio
- Elegir modo: Trabajo solo / Tengo equipo
- Datos básicos del negocio
- Configurar primera caja
- Configurar medios de pago

## Operación diaria
- Inicio / caja actual
- Abrir caja
- Nueva venta
- Detalle de venta
- Seleccionar medio de pago
- Registrar efectivo
- Capturar/adjuntar comprobante
- Analizando evidencia
- Resultado del análisis
- Revisión manual
- Venta conciliada
- Historial de ventas
- Detalle de pago

## Cierre y conciliación
- Resumen de turno
- Iniciar cierre
- Conteo de efectivo
- Totales por medio
- Diferencia encontrada
- Explicación de diferencia
- Revisión de operaciones candidatas
- Resolver anomalía
- Cierre completado

## Gestión del dueño
- Dashboard
- Ventas
- Pagos
- Cajas
- Cierres
- Diferencias/anomalías
- Reportes
- Sucursales
- Usuarios/trabajadores
- Mi plan (suscripción SaaS del negocio; OWNER/ADMIN en modo lectura)
- Cuentas/medios de cobro
- Auditoría

## SaaS admin interno
- Negocios
- Planes/suscripciones
- Consumo OCR
- Jobs/incidencias
- Feature flags
- Proveedores/adaptadores
- Auditoría administrativa

### Experience / role mapping

Mobile-primary:
- `SOLO` + `OWNER`: flujo operacional completo sin crear un `WORKER` artificial.
- `TEAM` + `WORKER`: flujo operacional diario de caja según permisos e invariantes.

Mobile + desktop management:
- `OWNER`: operación y gobierno completo del negocio.
- `ADMIN`: supervisión, configuración y operación del negocio.

Internal desktop:
- SaaS Admin pertenece a un boundary separado y futuro.

`operating_mode` (`SOLO` / `TEAM`) describe la experiencia del producto; no es un rol
ni concede autorización. `SaaS Admin` no es `Business ADMIN`, y `OWNER` tampoco es un
administrador de plataforma.

### Mobile Navigation Structure (PRODUCT-FLOW-001B)

Barra inferior móvil primaria:
- `Inicio` (`/dashboard`): visión operacional adaptada al rol/modo.
- `Nueva venta` (`/sales/new`): CTA táctil prominente al alcance del pulgar.
- `Caja` (`/cash`): gestión de caja y turno diario.
- `Más`: menú deslizante/drawer con accesos secundarios según capabilities:
  - Operación: Ventas (`/sales`), Pagos (`/payments`), Cierre de caja (`/cash/close`).
  - Gestión: Reportes y auditoría (`/reports`) — visible únicamente si posee capability `view_financial_audit` (OWNER/ADMIN).
  - Negocio: Selector de negocio / Crear nuevo negocio.

Estados de bootstrap y acceso:
- `loading`: verificación inicial de negocios y contexto sin flash de menú incorrecto.
- `onboarding`: pantalla "Configura tu negocio" cuando el usuario tiene 0 negocios (o crea otro).
- `selection`: selector de negocio cuando el usuario posee >1 negocios.
- `error`: estado de fallo de contexto con opción de reintento.
- `ready`: shell operacional según permisos autoritativos del backend.

Nota: varios elementos son estados de una misma pantalla, no rutas independientes.
