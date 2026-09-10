"""Pure conservative duplicate-signal rules over authoritative evidence fields."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Any

COMPOSITE_TIME_WINDOW = timedelta(seconds=90)


class DuplicateSignal(StrEnum):
    IDENTICAL_EVIDENCE_SHA = "IDENTICAL_EVIDENCE_SHA"
    SAME_OPERATION_CODE = "SAME_OPERATION_CODE"
    SAME_AMOUNT = "SAME_AMOUNT"
    SAME_METHOD = "SAME_METHOD"
    SAME_CURRENCY = "SAME_CURRENCY"
    NEAR_OCCURRED_AT = "NEAR_OCCURRED_AT"
    SAME_RECIPIENT = "SAME_RECIPIENT"


class DuplicateCandidateStatus(StrEnum):
    ACTIVE = "ACTIVE"
    SUPERSEDED = "SUPERSEDED"


@dataclass(frozen=True, slots=True)
class AuthoritativeFields:
    payment_method: str | None
    amount: Decimal | None
    currency: str | None
    operation_code: str | None
    recipient: str | None
    occurred_at: datetime | None

    @classmethod
    def from_json(cls, fields: dict[str, Any]) -> "AuthoritativeFields":
        return cls(
            payment_method=_normalized_identifier(_field_value(fields, "payment_method")),
            amount=_decimal(_field_value(fields, "amount")),
            currency=_normalized_identifier(_field_value(fields, "currency")),
            operation_code=_normalized_identifier(_field_value(fields, "operation_code")),
            recipient=_normalized_identifier(_field_value(fields, "recipient")),
            occurred_at=_datetime(_field_value(fields, "occurred_at")),
        )

    @property
    def exact_triple(self) -> tuple[str, Decimal, str] | None:
        if self.payment_method is None or self.amount is None or self.currency is None:
            return None
        return self.payment_method, self.amount, self.currency


def field_signals(
    left: AuthoritativeFields,
    right: AuthoritativeFields,
) -> frozenset[DuplicateSignal]:
    """Return signals only when operation-code or strict fallback rules fully match."""
    if left.exact_triple is None or left.exact_triple != right.exact_triple:
        return frozenset()

    common = {
        DuplicateSignal.SAME_METHOD,
        DuplicateSignal.SAME_AMOUNT,
        DuplicateSignal.SAME_CURRENCY,
    }
    if left.operation_code is not None and left.operation_code == right.operation_code:
        return frozenset({*common, DuplicateSignal.SAME_OPERATION_CODE})

    if left.operation_code is not None or right.operation_code is not None:
        return frozenset()
    if left.recipient is None or left.recipient != right.recipient:
        return frozenset()
    if left.occurred_at is None or right.occurred_at is None:
        return frozenset()
    if (left.occurred_at.tzinfo is None) != (right.occurred_at.tzinfo is None):
        return frozenset()
    if abs(left.occurred_at - right.occurred_at) > COMPOSITE_TIME_WINDOW:
        return frozenset()
    return frozenset(
        {
            *common,
            DuplicateSignal.NEAR_OCCURRED_AT,
            DuplicateSignal.SAME_RECIPIENT,
        }
    )


def _field_value(fields: dict[str, Any], name: str) -> str | None:
    field = fields.get(name)
    if not isinstance(field, dict):
        return None
    value = field.get("value")
    return value if isinstance(value, str) else None


def _normalized_identifier(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip().casefold()
    return normalized or None


def _decimal(value: str | None) -> Decimal | None:
    if value is None:
        return None
    try:
        return Decimal(value)
    except InvalidOperation:
        return None


def _datetime(value: str | None) -> datetime | None:
    if value is None:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed
