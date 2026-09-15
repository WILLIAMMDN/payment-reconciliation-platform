"""Deterministic, conservative normalization of OCR receipt text."""

import re
import unicodedata
from collections import defaultdict
from datetime import datetime

from recon_api.modules.extraction.domain.models import (
    NormalizedExtraction,
    NormalizedField,
    NormalizedFields,
    OcrDocument,
    OcrToken,
)

_METHOD_PATTERNS = (
    ("YAPE", re.compile(r"\byape\b", re.IGNORECASE)),
    ("PLIN", re.compile(r"\bplin\b", re.IGNORECASE)),
    (
        "BANK_TRANSFER",
        re.compile(r"\btransferencia(?:\s+bancaria)?\b", re.IGNORECASE),
    ),
)
_AMOUNT_PATTERN = re.compile(
    r"(?:(?:s\s*/|pen|importe|monto)\s*[:\-]?\s*)"
    r"(?P<whole>[0-9]{1,9})(?:[.,](?P<fraction>[0-9]{2}))?(?![0-9])",
    re.IGNORECASE,
)
_OPERATION_PATTERN = re.compile(
    r"(?:n(?:ro|°|º)?\.?\s*)?(?:operacion|codigo)\s*[:#\-]?\s*"
    r"(?P<value>[A-Z0-9][A-Z0-9\-]{5,31})\b",
    re.IGNORECASE,
)
_RECIPIENT_PATTERN = re.compile(
    r"(?:destinatario|recibido\s+por|para)\s*[:\-]?\s*(?P<value>[A-Za-z][A-Za-z .'-]{1,79})$",
    re.IGNORECASE,
)
_DATE_TIME_PATTERN = re.compile(
    r"\b(?P<day>0[1-9]|[12][0-9]|3[01])/(?P<month>0[1-9]|1[0-2])/"
    r"(?P<year>20[0-9]{2})\s+(?P<hour>[01][0-9]|2[0-3]):(?P<minute>[0-5][0-9])\b"
)
_TEXT_MONTHS = {
    "ene": 1,
    "feb": 2,
    "mar": 3,
    "abr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "ago": 8,
    "sep": 9,
    "sept": 9,
    "oct": 10,
    "nov": 11,
    "dic": 12,
}
_TEXT_DATE_TIME_PATTERN = re.compile(
    r"\b(?P<day>0?[1-9]|[12][0-9]|3[01])\s+"
    r"(?P<month_name>ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic)\.?\s+"
    r"(?P<year>20[0-9]{2})\s*(?:\|\s*)?"
    r"(?P<hour>0?[1-9]|1[0-2]):(?P<minute>[0-5][0-9])\s*"
    r"(?P<ampm>[ap])\.?\s*m\.?\b",
    re.IGNORECASE,
)


def _fold(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    return "".join(character for character in normalized if not unicodedata.combining(character))


def _lines(document: OcrDocument) -> list[tuple[str, tuple[OcrToken, ...]]]:
    grouped: dict[tuple[int, int, int, int], list[OcrToken]] = defaultdict(list)
    for token in document.tokens:
        if token.text.strip() and token.confidence >= 0:
            grouped[(token.page, token.block, token.paragraph, token.line)].append(token)
    return [
        (" ".join(token.text for token in tokens), tuple(tokens)) for tokens in grouped.values()
    ]


def _confidence(tokens: tuple[OcrToken, ...], matched_text: str) -> int:
    """Aggregate a field from matched-line words using their arithmetic mean.

    Only non-negative confidences reported by Tesseract participate. Matching words
    are preferred; if tokenization splits punctuation, the complete matched line is
    used. The result is bounded to the documented integer 0..100 range.
    """
    folded_match = _fold(matched_text).lower()
    selected = [
        token.confidence
        for token in tokens
        if _fold(token.text).lower().strip(" :#-/.") in folded_match
    ]
    values = selected or [token.confidence for token in tokens]
    if not values:
        return 0
    return max(0, min(100, round(sum(values) / len(values))))


def normalize_receipt(document: OcrDocument) -> NormalizedExtraction:
    """Extract only strongly labelled or explicitly formatted MVP receipt fields."""
    fields: NormalizedFields = {
        "payment_method": None,
        "amount": None,
        "currency": None,
        "operation_code": None,
        "recipient": None,
        "occurred_at": None,
    }
    lines = _lines(document)

    for line, tokens in lines:
        folded = _fold(line)
        if fields["payment_method"] is None:
            for value, pattern in _METHOD_PATTERNS:
                match = pattern.search(folded)
                if match:
                    fields["payment_method"] = NormalizedField(
                        value=value,
                        confidence=_confidence(tokens, match.group(0)),
                    )
                    break

        if fields["amount"] is None:
            amount_match = _AMOUNT_PATTERN.search(folded)
            if amount_match:
                amount_confidence = _confidence(tokens, amount_match.group(0))
                fraction = amount_match.group("fraction") or "00"
                fields["amount"] = NormalizedField(
                    value=f"{amount_match.group('whole')}.{fraction}",
                    confidence=amount_confidence,
                )
                fields["currency"] = NormalizedField(
                    value="PEN",
                    confidence=amount_confidence,
                )

        if fields["operation_code"] is None:
            operation_match = _OPERATION_PATTERN.search(folded)
            if operation_match:
                value = operation_match.group("value").upper()
                if not _DATE_TIME_PATTERN.fullmatch(value):
                    fields["operation_code"] = NormalizedField(
                        value=value,
                        confidence=_confidence(tokens, operation_match.group(0)),
                    )

        if fields["recipient"] is None:
            recipient_match = _RECIPIENT_PATTERN.search(folded)
            if recipient_match:
                value = " ".join(recipient_match.group("value").split()).strip(" .-")
                if any(character.isalpha() for character in value):
                    fields["recipient"] = NormalizedField(
                        value=value,
                        confidence=_confidence(tokens, recipient_match.group(0)),
                    )

        if fields["occurred_at"] is None:
            date_match = _DATE_TIME_PATTERN.search(folded)
            text_date_match = None if date_match else _TEXT_DATE_TIME_PATTERN.search(folded)
            active_date_match = date_match or text_date_match
            if active_date_match:
                try:
                    if date_match:
                        month = int(active_date_match.group("month"))
                        hour = int(active_date_match.group("hour"))
                    else:
                        month = _TEXT_MONTHS[active_date_match.group("month_name").lower()]
                        hour = int(active_date_match.group("hour"))
                        ampm = active_date_match.group("ampm").lower()
                        if ampm == "p" and hour != 12:
                            hour += 12
                        elif ampm == "a" and hour == 12:
                            hour = 0
                    value = datetime(
                        int(active_date_match.group("year")),
                        month,
                        int(active_date_match.group("day")),
                        hour,
                        int(active_date_match.group("minute")),
                    ).isoformat()
                except (KeyError, ValueError):
                    pass
                else:
                    fields["occurred_at"] = NormalizedField(
                        value=value,
                        confidence=_confidence(tokens, active_date_match.group(0)),
                    )

    confidences = [field.confidence for field in fields.values() if field is not None]
    overall = round(sum(confidences) / len(confidences)) if confidences else 0
    return NormalizedExtraction(fields=fields, overall_confidence=overall)
