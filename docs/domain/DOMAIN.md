# Domain Model v1

Tenant → Branch → Register → Shift
Tenant → Membership → User
Business → BusinessSubscription → Plan → Entitlement
Shift → Sale → SaleItem
Sale ↔ Payment mediante PaymentAllocation
Payment → PaymentEvidence → Extraction
Payment/Sale/Shift → Reconciliation → Anomaly
Shift → CashMovement
Shift → CashClose
Todas las mutaciones críticas → AuditEvent

`BusinessSubscription` es el plan SaaS del negocio y no una `Membership` de equipo. Ver
`docs/domain/SUBSCRIPTIONS.md`.

## Cuenta vs. negocio (ACCOUNT-FLOW-001)
- Account (identidad Supabase, `signup`): representa exactamente UNA persona. Nunca hay
  credenciales compartidas entre personas.
- Business (Tenant): entidad separada. Crear una cuenta NO otorga rol ni pertenencia a ningún
  negocio.
- El usuario obtiene el rol OWNER únicamente al crear un negocio (`POST /businesses`), que crea la
  membresía OWNER de forma atómica. Ver `docs/api/AUTHENTICATION-API-CONTRACT.md` (identidad) y
  `BusinessContextService` (bootstrap 0/1/N negocios tras autenticarse).

## Conceptos
- Relacion Capture V2: `Payment` es la declaracion financiera unica.
  `source=QADRA_SALE` exige asignacion total a Sale y conserva el Shift abierto derivado;
  `source=QUICK_CAPTURE` es digital, no fabrica Sale ni Shift de caja y converge por
  `client_capture_id`. `EXTERNAL_SYSTEM` queda reservado sin endpoint de ingreso.
- Sale: obligación comercial registrada por el negocio.
- Payment: intento/registro de pago por un medio concreto.
- Evidence: artefacto que respalda un pago (imagen, captura, notificación, etc.).
- Extraction: datos leídos de evidencia; probabilísticos.
- Reconciliation: evaluación entre lo esperado y lo registrado/confirmado.
- CashClose: foto contable-operativa del cierre de un turno.
