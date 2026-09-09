# Payment & Evidence States

Status: Payment verification vocabulary frozen for VS01 cash writes by
PAYMENT-SPEC-002. Digital-payment transitions remain outside this decision.

## Evidence status
UPLOADED → PROCESSING → EXTRACTED | FAILED → REVIEWED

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

## Duplicate status
NONE
POSSIBLE_DUPLICATE
CONFIRMED_DUPLICATE
RESOLVED_NOT_DUPLICATE
