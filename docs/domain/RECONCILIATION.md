# Reconciliation v1

## Nivel 1 — operación
Venta ↔ pago.
- expected_amount
- allocated_amount
- outstanding_amount
- tender/method consistency

## Nivel 2 — cierre de caja
Para efectivo:
expected_cash = opening_cash + cash_sales + cash_inflows - cash_refunds - payouts - cash_drops
cash_difference = counted_cash - expected_cash

Digital:
expected_digital_by_method = sum(ventas asignadas al método) - reversos/refunds
registered_digital_by_method = sum(pagos elegibles por método)

## Causas explicables
- SALE_WITHOUT_PAYMENT
- PAYMENT_WITHOUT_SALE
- UNDERPAID
- OVERPAID
- POSSIBLE_DUPLICATE
- CONFIRMED_DUPLICATE
- METHOD_MISMATCH
- RECIPIENT_MISMATCH
- TIMESTAMP_MISMATCH
- UNREVIEWED_EVIDENCE
- CASH_COUNT_DIFFERENCE

## Salida del motor
- status: BALANCED | DIFFERENCE | REVIEW_REQUIRED
- difference_amount
- confidence
- reason_codes[]
- candidate_operations[]
- rule_version
