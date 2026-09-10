"""Unit tests for evidence-review validation and effective-field provenance."""

import pytest
from pydantic import ValidationError

from recon_api.modules.payments.domain.reviews import (
    apply_review_corrections,
    effective_fields_from_ocr,
)
from recon_api.modules.payments.presentation.review_schemas import EvidenceReviewCreate


def test_partial_corrections_preserve_ocr_values_and_confidence() -> None:
    original = effective_fields_from_ocr(
        {
            "payment_method": {"value": "YAPE", "confidence": 94},
            "amount": {"value": "49.00", "confidence": 71},
            "currency": {"value": "PEN", "confidence": 88},
        }
    )

    reviewed = apply_review_corrections(original, {"amount": "50.00"})

    assert reviewed["payment_method"] == {
        "value": "YAPE",
        "source": "OCR",
        "ocr_confidence": 94,
    }
    assert reviewed["amount"] == {
        "value": "50.00",
        "source": "HUMAN_REVIEW",
        "ocr_confidence": 71,
    }


def test_present_null_explicitly_clears_value_while_absent_key_preserves_it() -> None:
    original = effective_fields_from_ocr(
        {
            "operation_code": {"value": "OP-123", "confidence": 62},
            "recipient": {"value": "Tienda", "confidence": 81},
        }
    )

    reviewed = apply_review_corrections(original, {"operation_code": None})

    assert reviewed["operation_code"] == {
        "value": None,
        "source": "HUMAN_REVIEW",
        "ocr_confidence": 62,
    }
    assert reviewed["recipient"] == {
        "value": "Tienda",
        "source": "OCR",
        "ocr_confidence": 81,
    }


@pytest.mark.parametrize("amount", ["50", "50.0", "50.000", 50.0, "-1.00"])
def test_amount_requires_an_exact_decimal_string(amount: object) -> None:
    with pytest.raises(ValidationError):
        EvidenceReviewCreate.model_validate(
            {"corrections": {"amount": amount}, "reason": "Correct visible amount"}
        )


def test_review_schema_allows_empty_acceptance_and_explicit_null() -> None:
    accepted = EvidenceReviewCreate.model_validate(
        {"corrections": {}, "reason": "OCR fields accepted"}
    )
    cleared = EvidenceReviewCreate.model_validate(
        {"corrections": {"recipient": None}, "reason": "Recipient is not visible"}
    )

    assert accepted.corrections.model_dump(exclude_unset=True) == {}
    assert cleared.corrections.model_dump(exclude_unset=True) == {"recipient": None}


@pytest.mark.parametrize(
    "corrections",
    [
        {"payment_method": "CASH"},
        {"currency": "USD"},
        {"recipient": "<script>alert(1)</script>"},
        {"operation_code": "OP\u0000BAD"},
        {"invented": "value"},
    ],
)
def test_review_schema_rejects_disallowed_or_unsafe_corrections(
    corrections: dict[str, object],
) -> None:
    with pytest.raises(ValidationError):
        EvidenceReviewCreate.model_validate({"corrections": corrections, "reason": "Human review"})
