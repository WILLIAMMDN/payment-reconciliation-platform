# Domain Model v1

Tenant → Branch → Register → Shift
Tenant → Membership → User
Shift → Sale → SaleItem
Sale ↔ Payment mediante PaymentAllocation
Payment → PaymentEvidence → Extraction
Payment/Sale/Shift → Reconciliation → Anomaly
Shift → CashMovement
Shift → CashClose
Todas las mutaciones críticas → AuditEvent

## Conceptos
- Sale: obligación comercial registrada por el negocio.
- Payment: intento/registro de pago por un medio concreto.
- Evidence: artefacto que respalda un pago (imagen, captura, notificación, etc.).
- Extraction: datos leídos de evidencia; probabilísticos.
- Reconciliation: evaluación entre lo esperado y lo registrado/confirmado.
- CashClose: foto contable-operativa del cierre de un turno.
