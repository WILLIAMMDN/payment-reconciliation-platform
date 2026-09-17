# System Architecture v1

## Estilo
Modular monolith + workers asíncronos. Separación fuerte por módulos; extracción a servicios independientes sólo cuando exista necesidad operativa real.

## Módulos backend
- identity_access
- tenants
- branches
- registers
- shifts
- sales
- payments
- evidence
- extraction
- reconciliation
- anomalies
- closing
- audit
- subscriptions (plan/capability reads; provider-agnostic)
- billing_admin (posterior)

## Frontend
Angular 22, standalone components, TypeScript strict, Signals para estado local/derivado, RxJS para streams async, Angular Router, Reactive Forms, NG-ZORRO 22.

## Mobile
Capacitor para cámara, filesystem/share y empaquetado. Plugin Kotlin propio sólo para notification listener o APIs Android específicas.

## Flujo evidencia
Cliente → app → presigned upload → S3/MinIO → finalización y auditoría en FastAPI.

El OCR online se ejecuta fuera de Render: cliente/flujo online → Supabase Edge
Function → OCR.space. La integración que persiste el resultado normalizado se entrega
por separado. Crear una venta, registrar un pago y finalizar evidencia no esperan OCR
ni requieren polling.

En VS02-005, la finalización de evidencia evalúa SHA y la revisión humana reevalúa las
reglas de campos mediante el mismo servicio aplicativo de detección básica. El pipeline
histórico también lo invocaba al completar extracción. La integración online separada
debe conservar esa llamada transaccional cuando persista resultados normalizados. Un
advisory transaction lock por Business más la identidad única del par hace converger
entregas concurrentes sin una segunda infraestructura Redis.

## Flujo de reconciliación y detección de anomalías (VS03-001)
Reconciliación de turno genera snapshots append-preserved inmutables bajo demanda:
Actor (o worker) → POST /shifts/{id}/reconciliation → idempotency claim → snapshot PostgreSQL con bloqueo exclusivo del Shift (`SELECT ... FOR UPDATE`) → evaluación determinista pura de 6 reglas de anomalía → persistencia inmutable de `ReconciliationRun` y `ReconciliationAnomaly` (con trigger PostgreSQL append-only) → auditoría (`RECONCILIATION_COMPLETED`) y outbox (`reconciliation.completed`) → commit atómico.

Consultas de anomalías (`GET /shifts/{id}/anomalies` y `GET /shifts/{id}/reconciliation/latest`) leen exclusivamente el último snapshot persistido; nunca recalculan al vuelo ni alteran hechos financieros fuente. Reintentos concurrentes con la misma idempotency key devuelven el replay exacto; requests concurrentes con claves distintas generan ejecuciones secuencializadas independientes sin bloqueos huérfanos ni deadlocks.

La resolución manual agrega una fila append-only en `reconciliation_anomaly_resolutions`; no
actualiza la anomalía ni el run. Una restricción única permite una resolución final por anomalía y
el bloqueo de la fila de anomalía serializa carreras. El read model deriva `OPEN` o `RESOLVED` al
unir esa fila y sólo las observaciones abiertas alimentan `total_open_anomalies` y sus conteos.

## Integraciones
PaymentProviderAdapter abstrae Yape/Plin/bancos/importadores/futuras APIs.

## Eventos internos iniciales
- sale.created
- payment.recorded
- evidence.reviewed
- payment.possible_duplicate_detected
- reconciliation.requested
- anomaly.detected
- cash_close.completed

`evidence.uploaded` y `extraction.completed` pueden existir en el historial, pero el
fast-path nuevo no los produce para iniciar OCR en Render.

## Escalamiento
No Kafka/Kubernetes/Temporal en Sprint 0. Temporal se evalúa cuando workflows durables/compensaciones superen la capacidad del patrón outbox + worker.
