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

## Integraciones
PaymentProviderAdapter abstrae Yape/Plin/bancos/importadores/futuras APIs.

## Eventos internos iniciales
- sale.created
- payment.recorded
- evidence.uploaded
- extraction.completed
- reconciliation.requested
- anomaly.detected
- cash_close.completed

## Escalamiento
No Kafka/Kubernetes/Temporal en Sprint 0. Temporal se evalúa cuando workflows durables/compensaciones superen la capacidad del patrón outbox + worker.
