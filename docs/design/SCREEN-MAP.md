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

Nota: varios elementos son estados de una misma pantalla, no rutas independientes.
