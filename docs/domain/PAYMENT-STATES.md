# Payment & Evidence States

Status: Payment verification vocabulary frozen for VS01 cash writes by
PAYMENT-SPEC-002. Digital-payment transitions remain outside this decision.

## Evidence status

```text
UPLOADED → PROCESSING → EXTRACTED ───────────────→ REVIEWED
                          FAILED (eligible OCR) ─→ REVIEWED
                          FAILED (integrity) ────→ no review
```

Human review is append-only. The first valid review changes the evidence to
`REVIEWED`; later corrections create revision `N+1` and retain that status. Review is
allowed for a trustworthy final artifact after successful extraction or an OCR-only
failure (`OCR_NO_TEXT`, `OCR_TIMEOUT`, `OCR_ENGINE_ERROR`, or
`OCR_ENGINE_UNAVAILABLE`). Integrity failures such as `STORAGE_HASH_MISMATCH`,
`INVALID_FINAL_STORAGE_KEY`, and `STORAGE_OBJECT_NOT_FOUND` cannot be reviewed.

`REVIEWED` means only that a human inspected and accepted or corrected the evidence
fields. It never means that Yape, Plin, a bank, or another authoritative source
confirmed funds. The related Payment remains `RECORDED` in VS02-004.

## Payment verification status
RECORDED
ANALYZED
CONSISTENT
VERIFIED
CONFIRMED
REVIEW_REQUIRED
SUSPICIOUS
REJECTED
REVERSED

Regla: CONFIRMED exige fuente autoritativa financiera; OCR por sí solo nunca produce CONFIRMED.

### Cash payment in VS01

`Payment(method=CASH)` is created with `verification_status=RECORDED`.
For cash, `RECORDED` means that an authorized actor recorded receipt of the
physical tender and the Payment and its one full PaymentAllocation committed in
the same transaction. It is therefore eligible for the Shift's expected-cash
calculation. It does not mean that external funds were confirmed and it makes no
claim about evidence or OCR.

`RECORDED` is the only Payment verification status produced for cash in VS01.
`ANALYZED`, `CONSISTENT`, `VERIFIED`, `CONFIRMED`, `REVIEW_REQUIRED`,
`SUSPICIOUS`, and `REJECTED` belong to workflows that VS01 cash does not invoke.
`REVERSED` is not reachable because cash-Payment refund/reversal is outside
VS01. No transition endpoint is exposed for a VS01 cash Payment.

### Digital payment in VS02-001

`Payment(method IN (YAPE, PLIN, BANK_TRANSFER))` is created with `verification_status=RECORDED`.

Interpretación digital de `RECORDED`:
"El operador registró que el cliente declaró/realizó un pago digital."

NO significa:
- banco confirmado;
- Yape confirmado;
- Plin confirmado;
- fondos verificados.

Principio crítico: **Evidence analyzed != funds confirmed.**
Un comprobante subido, procesado, con OCR exitoso y campos coincidentes NUNCA significa automáticamente `CONFIRMED`. `CONFIRMED` exige fuente financiera autoritativa. VS02-001 NO produce `CONFIRMED`.
Digital payment no afecta `CashPosition.expected_cash` (solo `Payment(method=CASH)` contribuye a la gaveta física).
Todo Digital Payment nuevo nace con `duplicate_status=NONE`.


## Duplicate status
NONE
POSSIBLE_DUPLICATE
CONFIRMED_DUPLICATE
RESOLVED_NOT_DUPLICATE
