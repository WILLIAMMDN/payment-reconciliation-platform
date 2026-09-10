"""Pure tests for conservative duplicate field rules."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

from recon_api.modules.payments.domain.duplicates import (
    AuthoritativeFields,
    DuplicateSignal,
    field_signals,
)


def _fields(
    *,
    method: str = " YAPE ",
    amount: str = "50.00",
    currency: str = "PEN",
    operation_code: str | None = " Op-123 ",
    recipient: str | None = " Bodega Uno ",
    occurred_at: datetime | None = datetime(2026, 9, 10, 20, 0, tzinfo=UTC),
) -> AuthoritativeFields:
    return AuthoritativeFields(
        payment_method=method.strip().casefold(),
        amount=Decimal(amount),
        currency=currency.casefold(),
        operation_code=operation_code.strip().casefold() if operation_code else None,
        recipient=recipient.strip().casefold() if recipient else None,
        occurred_at=occurred_at,
    )


def test_operation_code_rule_requires_exact_method_amount_and_currency() -> None:
    signals = field_signals(_fields(), _fields(operation_code="OP-123"))

    assert signals == {
        DuplicateSignal.SAME_METHOD,
        DuplicateSignal.SAME_AMOUNT,
        DuplicateSignal.SAME_CURRENCY,
        DuplicateSignal.SAME_OPERATION_CODE,
    }
    assert field_signals(_fields(), _fields(method="PLIN")) == set()
    assert field_signals(_fields(), _fields(amount="50.01")) == set()


def test_amount_and_method_without_operation_or_composite_signals_never_match() -> None:
    assert (
        field_signals(
            _fields(operation_code=None, recipient=None, occurred_at=None),
            _fields(operation_code=None, recipient=None, occurred_at=None),
        )
        == set()
    )


def test_composite_rule_requires_recipient_and_90_second_window() -> None:
    occurred_at = datetime(2026, 9, 10, 20, 0, tzinfo=UTC)
    matching = field_signals(
        _fields(operation_code=None, occurred_at=occurred_at),
        _fields(operation_code=None, occurred_at=occurred_at + timedelta(seconds=90)),
    )

    assert DuplicateSignal.NEAR_OCCURRED_AT in matching
    assert DuplicateSignal.SAME_RECIPIENT in matching
    assert (
        field_signals(
            _fields(operation_code=None, occurred_at=occurred_at),
            _fields(operation_code=None, occurred_at=occurred_at + timedelta(seconds=91)),
        )
        == set()
    )
    assert (
        field_signals(
            _fields(operation_code=None, occurred_at=occurred_at),
            _fields(operation_code=None, recipient="Other", occurred_at=occurred_at),
        )
        == set()
    )


def test_fallback_is_disabled_when_either_operation_code_is_present() -> None:
    assert (
        field_signals(
            _fields(operation_code="OP-A"),
            _fields(operation_code=None),
        )
        == set()
    )
    assert (
        field_signals(
            _fields(operation_code="OP-A"),
            _fields(operation_code="OP-B"),
        )
        == set()
    )


def test_normalized_ocr_local_timestamps_can_drive_fallback() -> None:
    left = AuthoritativeFields.from_json(
        {
            "payment_method": {"value": "YAPE"},
            "amount": {"value": "50.00"},
            "currency": {"value": "PEN"},
            "operation_code": None,
            "recipient": {"value": "Bodega Uno"},
            "occurred_at": {"value": "2026-09-10T20:00:00"},
        }
    )
    right = AuthoritativeFields.from_json(
        {
            "payment_method": {"value": "YAPE"},
            "amount": {"value": "50.00"},
            "currency": {"value": "PEN"},
            "operation_code": None,
            "recipient": {"value": "Bodega Uno"},
            "occurred_at": {"value": "2026-09-10T20:01:00"},
        }
    )

    assert DuplicateSignal.NEAR_OCCURRED_AT in field_signals(left, right)
