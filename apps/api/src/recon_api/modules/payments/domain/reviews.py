"""Pure rules for auditable human review of normalized OCR fields."""

from collections.abc import Mapping
from enum import StrEnum
from typing import Final

REVIEWABLE_FIELD_NAMES: Final[tuple[str, ...]] = (
    "payment_method",
    "amount",
    "currency",
    "operation_code",
    "recipient",
    "occurred_at",
)


class ReviewFieldSource(StrEnum):
    """Origin of the currently effective field value."""

    OCR = "OCR"
    HUMAN_REVIEW = "HUMAN_REVIEW"


def effective_fields_from_ocr(
    ocr_fields: Mapping[str, object],
) -> dict[str, object]:
    """Convert immutable OCR output to the explicit effective-field contract."""
    result: dict[str, object] = {}
    for name in REVIEWABLE_FIELD_NAMES:
        detected = ocr_fields.get(name)
        if isinstance(detected, dict):
            result[name] = {
                "value": detected.get("value"),
                "source": ReviewFieldSource.OCR.value,
                "ocr_confidence": detected.get("confidence"),
            }
        else:
            result[name] = {
                "value": None,
                "source": ReviewFieldSource.OCR.value,
                "ocr_confidence": None,
            }
    return result


def apply_review_corrections(
    previous_effective_fields: Mapping[str, object],
    corrections: Mapping[str, str | None],
) -> dict[str, object]:
    """Apply present keys only; an explicit null intentionally clears a value."""
    unknown_fields = corrections.keys() - set(REVIEWABLE_FIELD_NAMES)
    if unknown_fields:
        raise ValueError("corrections contain a non-reviewable field")
    effective: dict[str, object] = {
        name: dict(_field(previous_effective_fields, name)) for name in REVIEWABLE_FIELD_NAMES
    }
    for name, value in corrections.items():
        current = effective[name]
        if not isinstance(current, dict):
            raise ValueError("effective field snapshot is invalid")
        effective[name] = {
            "value": value,
            "source": ReviewFieldSource.HUMAN_REVIEW.value,
            "ocr_confidence": current.get("ocr_confidence"),
        }
    return effective


def _field(fields: Mapping[str, object], name: str) -> Mapping[str, object]:
    field = fields.get(name)
    if not isinstance(field, dict):
        return {"value": None, "source": ReviewFieldSource.OCR.value, "ocr_confidence": None}
    return field
