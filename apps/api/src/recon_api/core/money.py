"""Core monetary validation and presentation boundaries.

Implements ADR-004 and the canonical financial money contract:
- HTTP: Exact two-decimal string matching ^[0-9]+\\.[0-9]{2}$
- Python: Decimal
- PostgreSQL: NUMERIC(18, 2)
- Currency: ISO 4217 CHAR(3)
"""

import re
from decimal import Decimal
from typing import Annotated

from pydantic import BeforeValidator, PlainSerializer, WithJsonSchema

EXACT_NON_NEGATIVE_MONEY_PATTERN = r"^[0-9]+\.[0-9]{2}$"
EXACT_SIGNED_MONEY_PATTERN = r"^-?[0-9]+\.[0-9]{2}$"
ISO_4217_CURRENCY_PATTERN = r"^[A-Z]{3}$"

_EXACT_NON_NEGATIVE_MONEY_REGEX = re.compile(EXACT_NON_NEGATIVE_MONEY_PATTERN)
_EXACT_SIGNED_MONEY_REGEX = re.compile(EXACT_SIGNED_MONEY_PATTERN)
_ISO_4217_CURRENCY_REGEX = re.compile(ISO_4217_CURRENCY_PATTERN)


def validate_exact_non_negative_money(value: object) -> Decimal:
    """Validate that input is an exact two-decimal string or exact Decimal without float conversion.

    Rejects:
    - JSON numbers (int, float) such as 0, 100, 100.0, 100.25
    - Booleans
    - Exponent notation ('1e2')
    - Non-finite values ('NaN', 'Infinity')
    - Negative amounts ('-1.00')
    - Deviations from 2 decimal digits ('100', '100.0', '100.001')
    """
    if isinstance(value, bool) or not isinstance(value, (str, Decimal)):
        raise ValueError("Money value must be an exact decimal string, not a number or other type.")

    value_str = str(value)
    if not _EXACT_NON_NEGATIVE_MONEY_REGEX.match(value_str):
        raise ValueError(
            "Money value must be an exact non-negative decimal string with two decimal places "
            "(e.g. '150.25')."
        )

    return Decimal(value_str)


def validate_currency_code(value: object) -> str:
    """Validate an uppercase three-letter currency snapshot without coercion."""
    if not isinstance(value, str) or _ISO_4217_CURRENCY_REGEX.fullmatch(value) is None:
        raise ValueError("Currency must be three uppercase letters.")
    return value


def validate_exact_signed_money(value: object) -> Decimal:
    """Validate the exact signed two-place representation used by differences."""
    if isinstance(value, bool) or not isinstance(value, (str, Decimal)):
        raise ValueError("Money value must be an exact decimal string, not a number or other type.")
    value_str = str(value)
    if not _EXACT_SIGNED_MONEY_REGEX.match(value_str):
        raise ValueError("Signed money must have exactly two decimal places.")
    return Decimal(value_str)


ExactNonNegativeMoney = Annotated[
    Decimal,
    BeforeValidator(validate_exact_non_negative_money),
    PlainSerializer(lambda d: f"{d:.2f}", return_type=str, when_used="json"),
    WithJsonSchema(
        {
            "type": "string",
            "pattern": EXACT_NON_NEGATIVE_MONEY_PATTERN,
            "examples": ["150.50"],
            "description": (
                "Exact non-negative major-unit amount with exactly two fractional digits; "
                "JSON numbers are invalid."
            ),
        }
    ),
]

ExactSignedMoney = Annotated[
    Decimal,
    BeforeValidator(validate_exact_signed_money),
    PlainSerializer(lambda d: f"{d:.2f}", return_type=str, when_used="json"),
    WithJsonSchema(
        {
            "type": "string",
            "pattern": EXACT_SIGNED_MONEY_PATTERN,
            "examples": ["-5.00"],
            "description": "Exact signed major-unit amount with exactly two fractional digits.",
        }
    ),
]

CurrencyCode = Annotated[
    str,
    BeforeValidator(validate_currency_code),
    WithJsonSchema(
        {
            "type": "string",
            "pattern": ISO_4217_CURRENCY_PATTERN,
            "examples": ["PEN"],
        }
    ),
]
