"""Unit tests for strict FIN-001 boundaries and canonical command identity."""

from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from recon_api.modules.cash_movements.presentation.schemas import (
    CashMovementCreate,
    CashMovementReversalCreate,
)
from recon_api.modules.financial_controls.application.service import CommandIdentity
from recon_api.modules.payments.presentation.schemas import (
    CashPaymentCreate,
    QuickCapturePaymentCreate,
)
from recon_api.modules.sales.presentation.schemas import SaleCreate


def _sale_payload() -> dict[str, object]:
    return {
        "branch_id": str(uuid4()),
        "register_id": str(uuid4()),
        "shift_id": str(uuid4()),
        "sale_number": "V-000001",
        "total_amount": "0.10",
        "currency": "PEN",
    }


@pytest.mark.parametrize(
    "invalid",
    [0.1, 1, "0.1", "0.100", "1e2", "-1.00", "+1.00", "1,00"],
)
def test_sale_money_boundary_rejects_noncanonical_values(invalid: object) -> None:
    with pytest.raises(ValidationError):
        SaleCreate.model_validate({**_sale_payload(), "total_amount": invalid})


def test_money_boundary_preserves_decimal_exactness() -> None:
    first = SaleCreate.model_validate(_sale_payload())
    second = SaleCreate.model_validate({**_sale_payload(), "total_amount": "0.20"})
    assert first.total_amount + second.total_amount == Decimal("0.30")


def test_quick_capture_boundary_preserves_exact_money_and_requires_aware_time() -> None:
    payload = {
        "client_capture_id": str(uuid4()),
        "method": "YAPE",
        "amount": "0.10",
        "currency": "PEN",
        "occurred_at": "2026-09-15T10:30:00-05:00",
    }
    model = QuickCapturePaymentCreate.model_validate(payload)
    assert model.amount + Decimal("0.20") == Decimal("0.30")

    for invalid in (0.1, "0.001", "0.00", "-1.00"):
        with pytest.raises(ValidationError):
            QuickCapturePaymentCreate.model_validate({**payload, "amount": invalid})
    with pytest.raises(ValidationError):
        QuickCapturePaymentCreate.model_validate(
            {**payload, "occurred_at": "2026-09-15T10:30:00"}
        )


def test_payment_rejects_shift_source_and_unsupported_methods() -> None:
    base = {
        "sale_id": str(uuid4()),
        "method": "CASH",
        "amount": "10.00",
        "currency": "PEN",
    }
    with pytest.raises(ValidationError):
        CashPaymentCreate.model_validate({**base, "shift_id": str(uuid4())})
    with pytest.raises(ValidationError):
        CashPaymentCreate.model_validate({**base, "source": "MANUAL"})
    with pytest.raises(ValidationError):
        CashPaymentCreate.model_validate({**base, "method": "CARD"})

    for method in ("YAPE", "PLIN", "BANK_TRANSFER"):
        model = CashPaymentCreate.model_validate({**base, "method": method})
        assert model.method == method


def test_movement_boundary_forbids_direct_reversal_and_blank_reasons() -> None:
    base = {
        "shift_id": str(uuid4()),
        "type": "CASH_IN",
        "amount": "5.00",
        "currency": "PEN",
        "reason": "Drawer top-up",
    }
    with pytest.raises(ValidationError):
        CashMovementCreate.model_validate({**base, "type": "REVERSAL"})
    with pytest.raises(ValidationError):
        CashMovementCreate.model_validate({**base, "reason": "   "})
    with pytest.raises(ValidationError):
        CashMovementReversalCreate.model_validate({"reason": "\t"})


def test_idempotency_hash_covers_command_target_payload_and_actor() -> None:
    business_id = uuid4()
    actor_id = uuid4()
    base = CommandIdentity(
        business_id=business_id,
        key="opaque-key",
        command_name="CREATE_SALE",
        target_id="shift-1",
        actor_user_id=actor_id,
        payload={"amount": "10.00", "currency": "PEN"},
    )
    reordered = CommandIdentity(
        business_id=business_id,
        key="opaque-key",
        command_name="CREATE_SALE",
        target_id="shift-1",
        actor_user_id=actor_id,
        payload={"currency": "PEN", "amount": "10.00"},
    )
    changed = CommandIdentity(
        business_id=business_id,
        key="opaque-key",
        command_name="CREATE_CASH_MOVEMENT",
        target_id="shift-1",
        actor_user_id=actor_id,
        payload={"amount": "10.00", "currency": "PEN"},
    )
    assert base.request_hash == reordered.request_hash
    assert base.request_hash != changed.request_hash


def test_idempotency_hash_sensitive_to_captured_at() -> None:
    business_id = uuid4()
    actor_id = uuid4()
    base = CommandIdentity(
        business_id=business_id,
        key="opaque-key",
        command_name="FINALIZE_PAYMENT_EVIDENCE",
        target_id="pay-1",
        actor_user_id=actor_id,
        payload={"captured_at": "2026-09-09T20:00:00Z", "storage_key": "some-key"},
    )
    changed = CommandIdentity(
        business_id=business_id,
        key="opaque-key",
        command_name="FINALIZE_PAYMENT_EVIDENCE",
        target_id="pay-1",
        actor_user_id=actor_id,
        payload={"captured_at": "2026-09-09T20:01:00Z", "storage_key": "some-key"},
    )
    assert base.request_hash != changed.request_hash
