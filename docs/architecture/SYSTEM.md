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
- billing_admin (posterior)

## Frontend
Angular 22, standalone components, TypeScript strict, Signals para estado local/derivado, RxJS para streams async, Angular Router, Reactive Forms, NG-ZORRO 22.

## Mobile
Capacitor para cámara, filesystem/share y empaquetado. Plugin Kotlin propio sólo para notification listener o APIs Android específicas.

## Flujo evidencia
Cliente → app → presigned upload → S3/MinIO → evento outbox → worker OCR → extracción normalizada → reglas → reconciliation engine → estado/explicación.

En VS02-005, finalización de evidencia, finalización OCR y revisión humana invocan el
mismo servicio aplicativo de detección básica dentro de su transacción actual. SHA se
evalúa al finalizar el artefacto; las reglas de campos se evalúan al completar extracción
y se reevalúan tras `evidence.reviewed`. Un advisory transaction lock por Business más
la identidad única del par hace converger entregas at-least-once y consumidores
concurrentes sin polling ni una segunda infraestructura Redis.

## Flujo de reconciliación y detección de anomalías (VS03-001)
Reconciliación de turno genera snapshots append-preserved inmutables bajo demanda:
Actor (o worker) → POST /shifts/{id}/reconciliation → idempotency claim → snapshot PostgreSQL con bloqueo exclusivo del Shift (`SELECT ... FOR UPDATE`) → evaluación determinista pura de 6 reglas de anomalía → persistencia inmutable de `ReconciliationRun` y `ReconciliationAnomaly` (con trigger PostgreSQL append-only) → auditoría (`RECONCILIATION_COMPLETED`) y outbox (`reconciliation.completed`) → commit atómico.

Consultas de anomalías (`GET /shifts/{id}/anomalies` y `GET /shifts/{id}/reconciliation/latest`) leen exclusivamente el último snapshot persistido; nunca recalculan al vuelo ni alteran hechos financieros fuente. Reintentos concurrentes con la misma idempotency key devuelven el replay exacto; requests concurrentes con claves distintas generan ejecuciones secuencializadas independientes sin bloqueos huérfanos ni deadlocks.

## Integraciones
PaymentProviderAdapter abstrae Yape/Plin/bancos/importadores/futuras APIs.

## Eventos internos iniciales
- sale.created
- payment.recorded
- evidence.uploaded
- extraction.completed
- evidence.reviewed
- payment.possible_duplicate_detected
- reconciliation.requested
- anomaly.detected
- cash_close.completed

## Escalamiento
No Kafka/Kubernetes/Temporal en Sprint 0. Temporal se evalúa cuando workflows durables/compensaciones superen la capacidad del patrón outbox + worker.
