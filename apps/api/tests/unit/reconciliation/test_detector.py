"""Pure rule coverage for explainable reconciliation anomalies."""

from decimal import Decimal
from uuid import UUID

from recon_api.modules.reconciliation.domain.detector import detect_anomalies
from recon_api.modules.reconciliation.domain.entities import (
    AllocationFact,
    DuplicateCandidateFact,
    EvidenceMethodFact,
    PaymentFact,
    ReconciliationSourceSnapshot,
    SaleFact,
)
from recon_api.modules.reconciliation.domain.enums import (
    EvidenceMethodSource,
    ReconciliationAnomalyType,
)

SHIFT_ID = UUID("00000000-0000-0000-0000-000000000001")
SALE_UNPAID = UUID("10000000-0000-0000-0000-000000000001")
SALE_PAID = UUID("10000000-0000-0000-0000-000000000002")
SALE_MISMATCH = UUID("10000000-0000-0000-0000-000000000003")
SALE_POSSIBLE = UUID("10000000-0000-0000-0000-000000000004")
SALE_RELATED = UUID("10000000-0000-0000-0000-000000000005")
SALE_CONFIRMED = UUID("10000000-0000-0000-0000-000000000006")
PAYMENT_PAID = UUID("20000000-0000-0000-0000-000000000001")
PAYMENT_PARTIAL = UUID("20000000-0000-0000-0000-000000000002")
PAYMENT_ORPHAN = UUID("20000000-0000-0000-0000-000000000003")
PAYMENT_POSSIBLE = UUID("20000000-0000-0000-0000-000000000004")
PAYMENT_RELATED = UUID("20000000-0000-0000-0000-000000000005")
PAYMENT_CONFIRMED = UUID("20000000-0000-0000-0000-000000000006")
EVIDENCE_ID = UUID("30000000-0000-0000-0000-000000000001")
CANDIDATE_ID = UUID("40000000-0000-0000-0000-000000000001")


def _payment(
    payment_id: UUID,
    *,
    amount: str,
    method: str = "YAPE",
    duplicate_status: str = "NONE",
) -> PaymentFact:
    return PaymentFact(
        id=payment_id,
        method=method,
        amount=Decimal(amount),
        currency="PEN",
        verification_status="RECORDED",
        duplicate_status=duplicate_status,
    )


def test_detector_maps_unpaid_orphan_mismatch_and_duplicate_states_exactly() -> None:
    snapshot = ReconciliationSourceSnapshot(
        shift_id=SHIFT_ID,
        sales=(
            SaleFact(SALE_UNPAID, Decimal("10.00"), "PEN", "RECORDED"),
            SaleFact(SALE_PAID, Decimal("20.00"), "PEN", "RECORDED"),
            SaleFact(SALE_MISMATCH, Decimal("30.00"), "PEN", "RECORDED"),
            SaleFact(SALE_POSSIBLE, Decimal("50.00"), "PEN", "RECORDED"),
            SaleFact(SALE_RELATED, Decimal("50.00"), "PEN", "RECORDED"),
            SaleFact(SALE_CONFIRMED, Decimal("60.00"), "PEN", "RECORDED"),
        ),
        payments=(
            _payment(PAYMENT_PAID, amount="20.00"),
            _payment(PAYMENT_PARTIAL, amount="25.00"),
            _payment(PAYMENT_ORPHAN, amount="40.00"),
            _payment(
                PAYMENT_POSSIBLE,
                amount="50.00",
                duplicate_status="POSSIBLE_DUPLICATE",
            ),
            _payment(PAYMENT_RELATED, amount="50.00"),
            _payment(
                PAYMENT_CONFIRMED,
                amount="60.00",
                duplicate_status="CONFIRMED_DUPLICATE",
            ),
        ),
        allocations=(
            AllocationFact(PAYMENT_PAID, SALE_PAID, Decimal("20.00"), "PEN"),
            AllocationFact(PAYMENT_PARTIAL, SALE_MISMATCH, Decimal("25.00"), "PEN"),
            AllocationFact(PAYMENT_POSSIBLE, SALE_POSSIBLE, Decimal("50.00"), "PEN"),
            AllocationFact(PAYMENT_RELATED, SALE_RELATED, Decimal("50.00"), "PEN"),
            AllocationFact(PAYMENT_CONFIRMED, SALE_CONFIRMED, Decimal("60.00"), "PEN"),
        ),
        duplicate_candidates=(
            DuplicateCandidateFact(
                CANDIDATE_ID,
                PAYMENT_POSSIBLE,
                PAYMENT_RELATED,
                ("IDENTICAL_EVIDENCE_SHA",),
                "ACTIVE",
            ),
        ),
        evidence_methods=(),
        cash_close_difference=None,
    )

    anomalies = detect_anomalies(snapshot)
    by_type = {anomaly.type: anomaly for anomaly in anomalies}

    assert by_type[ReconciliationAnomalyType.SALE_WITHOUT_PAYMENT].sale_id == SALE_UNPAID
    mismatch = by_type[ReconciliationAnomalyType.PAYMENT_AMOUNT_MISMATCH]
    assert mismatch.expected_amount == Decimal("30.00")
    assert mismatch.observed_amount == Decimal("25.00")
    assert by_type[ReconciliationAnomalyType.PAYMENT_WITHOUT_SALE].payment_id == PAYMENT_ORPHAN
    possible = by_type[ReconciliationAnomalyType.POSSIBLE_DUPLICATE_PAYMENT]
    assert possible.payment_id == PAYMENT_POSSIBLE
    assert possible.related_payment_id == PAYMENT_RELATED
    assert possible.details == {
        "reason_code": "ACTIVE_DUPLICATE_CANDIDATE",
        "candidate_id": str(CANDIDATE_ID),
        "signals": ["IDENTICAL_EVIDENCE_SHA"],
    }
    confirmed = by_type[ReconciliationAnomalyType.CONFIRMED_DUPLICATE_PAYMENT]
    assert confirmed.payment_id == PAYMENT_CONFIRMED
    assert all(
        amount is None or isinstance(amount, Decimal)
        for anomaly in anomalies
        for amount in (anomaly.expected_amount, anomaly.observed_amount)
    )


def test_fully_paid_sale_and_superseded_candidate_produce_no_anomaly() -> None:
    snapshot = ReconciliationSourceSnapshot(
        shift_id=SHIFT_ID,
        sales=(SaleFact(SALE_PAID, Decimal("20.00"), "PEN", "RECORDED"),),
        payments=(_payment(PAYMENT_PAID, amount="20.00"),),
        allocations=(
            AllocationFact(PAYMENT_PAID, SALE_PAID, Decimal("20.00"), "PEN"),
        ),
        duplicate_candidates=(
            DuplicateCandidateFact(
                CANDIDATE_ID,
                PAYMENT_PAID,
                PAYMENT_RELATED,
                ("SAME_OPERATION_CODE",),
                "SUPERSEDED",
            ),
        ),
        evidence_methods=(),
        cash_close_difference=None,
    )

    assert detect_anomalies(snapshot) == ()


def test_method_comparison_uses_known_authoritative_value_without_false_unknown() -> None:
    payment = _payment(PAYMENT_PAID, amount="20.00", method="YAPE")
    base = dict(
        shift_id=SHIFT_ID,
        sales=(),
        payments=(payment,),
        allocations=(),
        duplicate_candidates=(),
        cash_close_difference=None,
    )

    mismatch = detect_anomalies(
        ReconciliationSourceSnapshot(
            **base,
            evidence_methods=(
                EvidenceMethodFact(
                    PAYMENT_PAID,
                    EVIDENCE_ID,
                    "PLIN",
                    EvidenceMethodSource.HUMAN_REVIEW,
                ),
            ),
        )
    )
    method_anomaly = next(
        anomaly
        for anomaly in mismatch
        if anomaly.type is ReconciliationAnomalyType.DECLARED_METHOD_MISMATCH
    )
    assert method_anomaly.details == {
        "reason_code": "DECLARED_YAPE_DETECTED_PLIN",
        "evidence_id": str(EVIDENCE_ID),
        "detected_method_source": "HUMAN_REVIEW",
    }

    for detected_method in ("YAPE", "UNKNOWN", None):
        anomalies = detect_anomalies(
            ReconciliationSourceSnapshot(
                **base,
                evidence_methods=(
                    EvidenceMethodFact(
                        PAYMENT_PAID,
                        EVIDENCE_ID,
                        detected_method,
                        EvidenceMethodSource.OCR,
                    ),
                ),
            )
        )
        assert all(
            anomaly.type is not ReconciliationAnomalyType.DECLARED_METHOD_MISMATCH
            for anomaly in anomalies
        )
