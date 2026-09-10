"""Framework-independent OCR and normalized extraction values."""

from dataclasses import dataclass
from enum import StrEnum


class ExtractionStatus(StrEnum):
    """Durable extraction lifecycle owned by the OCR processor."""

    PROCESSING = "PROCESSING"
    EXTRACTED = "EXTRACTED"
    FAILED = "FAILED"


class ExtractedPaymentMethod(StrEnum):
    """Conservative payment-method vocabulary for receipt text."""

    YAPE = "YAPE"
    PLIN = "PLIN"
    BANK_TRANSFER = "BANK_TRANSFER"
    UNKNOWN = "UNKNOWN"


class ExtractionErrorCode(StrEnum):
    """Stable permanent failure codes exposed by the read API."""

    INVALID_FINAL_STORAGE_KEY = "INVALID_FINAL_STORAGE_KEY"
    STORAGE_OBJECT_NOT_FOUND = "STORAGE_OBJECT_NOT_FOUND"
    STORAGE_HASH_MISMATCH = "STORAGE_HASH_MISMATCH"
    OCR_ENGINE_UNAVAILABLE = "OCR_ENGINE_UNAVAILABLE"
    OCR_ENGINE_ERROR = "OCR_ENGINE_ERROR"
    OCR_TIMEOUT = "OCR_TIMEOUT"
    OCR_NO_TEXT = "OCR_NO_TEXT"


@dataclass(frozen=True, slots=True)
class OcrToken:
    """One word and the real confidence reported by the OCR engine."""

    text: str
    confidence: int
    page: int
    block: int
    paragraph: int
    line: int


@dataclass(frozen=True, slots=True)
class OcrDocument:
    """Raw OCR text plus word-level confidence observations."""

    raw_text: str
    tokens: tuple[OcrToken, ...]


@dataclass(frozen=True, slots=True)
class NormalizedField:
    """A detected string value and deterministic confidence percentage."""

    value: str
    confidence: int

    def as_json(self) -> dict[str, object]:
        return {"value": self.value, "confidence": self.confidence}


type NormalizedFields = dict[str, NormalizedField | None]


@dataclass(frozen=True, slots=True)
class NormalizedExtraction:
    """Conservative parser output; amount remains a decimal string."""

    fields: NormalizedFields
    overall_confidence: int

    def fields_as_json(self) -> dict[str, object]:
        return {
            name: field.as_json() if field is not None else None
            for name, field in self.fields.items()
        }


class PermanentExtractionError(RuntimeError):
    """A deterministic processing failure that should be persisted and acknowledged."""

    def __init__(self, code: ExtractionErrorCode, message: str) -> None:
        super().__init__(message)
        self.code = code
