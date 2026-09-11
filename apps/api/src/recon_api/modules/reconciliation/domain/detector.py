"""Pure and deterministic explainable anomaly rules."""

from collections import defaultdict
from decimal import Decimal
from uuid import UUID

from recon_api.modules.reconciliation.domain.entities import (
    AllocationFact,
    AnomalyDraft,
    PaymentFact,
    ReconciliationSourceSnapshot,
    SaleFact,
)
from recon_api.modules.reconciliation.domain.enums import ReconciliationAnomalyType

_KNOWN_METHODS = frozenset({"CASH", "YAPE", "PLIN", "BANK_TRANSFER"})


def _uuid_key(value: UUID | None) -> str:
    return str(value) if value is not None else ""


def _draft_key(draft: AnomalyDraft) -> tuple[int, str, str, str]:
    type_order = list(ReconciliationAnomalyType).index(draft.type)
    return (
        type_order,
        _uuid_key(draft.sale_id),
        _uuid_key(draft.payment_id),
        _uuid_key(draft.related_payment_id),
    )


def _valid_allocations(
    snapshot: ReconciliationSourceSnapshot,
) -> tuple[AllocationFact, ...]:
    """Keep tenant-bound allocations whose Shift entities and currency agree."""
    sales = {sale.id: sale for sale in snapshot.sales}
    payments = {payment.id: payment for payment in snapshot.payments}
    return tuple(
        allocation
        for allocation in snapshot.allocations
        if (sale := sales.get(allocation.sale_id)) is not None
        and (payment := payments.get(allocation.payment_id)) is not None
        and allocation.currency == sale.currency == payment.currency
    )


def _sale_anomalies(
    sales: tuple[SaleFact, ...], allocations: tuple[AllocationFact, ...]
) -> list[AnomalyDraft]:
    allocated_by_sale: defaultdict[UUID, list[AllocationFact]] = defaultdict(list)
    for allocation in allocations:
        allocated_by_sale[allocation.sale_id].append(allocation)

    anomalies: list[AnomalyDraft] = []
    for sale in sales:
        sale_allocations = allocated_by_sale[sale.id]
        if not sale_allocations:
            anomalies.append(
                AnomalyDraft(
                    type=ReconciliationAnomalyType.SALE_WITHOUT_PAYMENT,
                    sale_id=sale.id,
                    expected_amount=sale.total_amount,
                    observed_amount=Decimal("0.0000"),
                    currency=sale.currency,
                    details={"reason_code": "NO_PAYMENT_ALLOCATION"},
                )
            )
            continue
        allocated_total = sum(
            (allocation.allocated_amount for allocation in sale_allocations),
            start=Decimal("0.0000"),
        )
        if allocated_total != sale.total_amount:
            anomalies.append(
                AnomalyDraft(
                    type=ReconciliationAnomalyType.PAYMENT_AMOUNT_MISMATCH,
                    sale_id=sale.id,
                    expected_amount=sale.total_amount,
                    observed_amount=allocated_total,
                    currency=sale.currency,
                    details={"reason_code": "ALLOCATED_TOTAL_DIFFERS"},
                )
            )
    return anomalies


def _payment_without_sale_anomalies(
    payments: tuple[PaymentFact, ...], allocations: tuple[AllocationFact, ...]
) -> list[AnomalyDraft]:
    allocated_payment_ids = {allocation.payment_id for allocation in allocations}
    return [
        AnomalyDraft(
            type=ReconciliationAnomalyType.PAYMENT_WITHOUT_SALE,
            payment_id=payment.id,
            observed_amount=payment.amount,
            currency=payment.currency,
            details={"reason_code": "PAYMENT_NOT_ALLOCATED"},
        )
        for payment in payments
        if payment.id not in allocated_payment_ids
    ]


def _duplicate_anomalies(snapshot: ReconciliationSourceSnapshot) -> list[AnomalyDraft]:
    payments = {payment.id: payment for payment in snapshot.payments}
    anomalies: list[AnomalyDraft] = []
    for candidate in snapshot.duplicate_candidates:
        if candidate.status != "ACTIVE":
            continue
        possible_participants = sorted(
            (
                payment_id
                for payment_id in (candidate.payment_a_id, candidate.payment_b_id)
                if payment_id in payments
                and payments[payment_id].duplicate_status == "POSSIBLE_DUPLICATE"
            ),
            key=str,
        )
        if possible_participants:
            payment_id = possible_participants[0]
            related_payment_id = (
                candidate.payment_b_id
                if candidate.payment_a_id == payment_id
                else candidate.payment_a_id
            )
            anomalies.append(
                AnomalyDraft(
                    type=ReconciliationAnomalyType.POSSIBLE_DUPLICATE_PAYMENT,
                    payment_id=payment_id,
                    related_payment_id=related_payment_id,
                    observed_amount=payments[payment_id].amount,
                    currency=payments[payment_id].currency,
                    details={
                        "reason_code": "ACTIVE_DUPLICATE_CANDIDATE",
                        "candidate_id": str(candidate.id),
                        "signals": list(candidate.signals),
                    },
                )
            )
    anomalies.extend(
        AnomalyDraft(
            type=ReconciliationAnomalyType.CONFIRMED_DUPLICATE_PAYMENT,
            payment_id=payment.id,
            observed_amount=payment.amount,
            currency=payment.currency,
            details={"reason_code": "PAYMENT_MARKED_CONFIRMED_DUPLICATE"},
        )
        for payment in snapshot.payments
        if payment.duplicate_status == "CONFIRMED_DUPLICATE"
    )
    return anomalies


def _method_anomalies(snapshot: ReconciliationSourceSnapshot) -> list[AnomalyDraft]:
    payments = {payment.id: payment for payment in snapshot.payments}
    anomalies: list[AnomalyDraft] = []
    for detected in snapshot.evidence_methods:
        payment = payments.get(detected.payment_id)
        declared_method = payment.method.strip().upper() if payment is not None else None
        detected_method = detected.method.strip().upper() if detected.method else None
        if (
            payment is None
            or declared_method not in _KNOWN_METHODS
            or detected_method not in _KNOWN_METHODS
            or declared_method == detected_method
        ):
            continue
        anomalies.append(
            AnomalyDraft(
                type=ReconciliationAnomalyType.DECLARED_METHOD_MISMATCH,
                payment_id=payment.id,
                observed_amount=payment.amount,
                currency=payment.currency,
                details={
                    "reason_code": f"DECLARED_{declared_method}_DETECTED_{detected_method}",
                    "evidence_id": str(detected.evidence_id),
                    "detected_method_source": detected.source.value,
                },
            )
        )
    return anomalies


def detect_anomalies(snapshot: ReconciliationSourceSnapshot) -> tuple[AnomalyDraft, ...]:
    """Evaluate every VS03-001 rule without changing any source fact."""
    allocations = _valid_allocations(snapshot)
    drafts = [
        *_sale_anomalies(snapshot.sales, allocations),
        *_payment_without_sale_anomalies(snapshot.payments, allocations),
        *_duplicate_anomalies(snapshot),
        *_method_anomalies(snapshot),
    ]
    return tuple(sorted(drafts, key=_draft_key))
