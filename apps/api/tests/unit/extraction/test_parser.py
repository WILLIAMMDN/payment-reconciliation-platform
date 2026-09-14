"""Conservative normalized receipt parser tests."""

from recon_api.modules.extraction.domain.models import OcrDocument, OcrToken
from recon_api.modules.extraction.domain.parser import normalize_receipt


def _document(*lines: str, confidence: int = 90) -> OcrDocument:
    tokens: list[OcrToken] = []
    for line_number, line in enumerate(lines, start=1):
        tokens.extend(
            OcrToken(
                text=word,
                confidence=confidence,
                page=1,
                block=1,
                paragraph=1,
                line=line_number,
            )
            for word in line.split()
        )
    return OcrDocument(raw_text="\n".join(lines), tokens=tuple(tokens))


def test_normalizes_yape_amount_operation_and_local_timestamp() -> None:
    result = normalize_receipt(
        _document(
            "Yape",
            "S/ 50.00",
            "Operación 123456789",
            "09/09/2026 20:10",
            confidence=92,
        )
    )

    fields = result.fields_as_json()
    assert fields["payment_method"] == {"value": "YAPE", "confidence": 92}
    assert fields["amount"] == {"value": "50.00", "confidence": 92}
    assert fields["currency"] == {"value": "PEN", "confidence": 92}
    assert fields["operation_code"] == {"value": "123456789", "confidence": 92}
    assert fields["occurred_at"] == {"value": "2026-09-09T20:10:00", "confidence": 92}
    assert fields["recipient"] is None
    assert result.overall_confidence == 92


def test_normalizes_real_yape_whole_amount_and_textual_timestamp() -> None:
    result = normalize_receipt(
        _document(
            "Yape",
            "S/ 25",
            "05 abr. 2024 | 11:31 p. m.",
            "Nro. de operacion 26101992",
            confidence=93,
        )
    )

    fields = result.fields_as_json()
    assert fields["amount"] == {"value": "25.00", "confidence": 93}
    assert fields["currency"] == {"value": "PEN", "confidence": 93}
    assert fields["operation_code"] == {"value": "26101992", "confidence": 93}
    assert fields["occurred_at"] == {"value": "2024-04-05T23:31:00", "confidence": 93}


def test_does_not_invent_financial_fields_from_unlabelled_noise() -> None:
    result = normalize_receipt(_document("ticket 123456789", "50.00", "gracias"))

    assert result.fields_as_json() == {
        "payment_method": None,
        "amount": None,
        "currency": None,
        "operation_code": None,
        "recipient": None,
        "occurred_at": None,
    }
    assert result.overall_confidence == 0


def test_recognizes_plin_and_generic_bank_transfer_without_fuzzy_matching() -> None:
    plin = normalize_receipt(_document("PLIN", "Monto: 20,50"))
    bank = normalize_receipt(_document("Transferencia bancaria", "Importe PEN 75.10"))

    assert plin.fields["payment_method"] is not None
    assert plin.fields["payment_method"].value == "PLIN"
    assert plin.fields["amount"] is not None
    assert plin.fields["amount"].value == "20.50"
    assert bank.fields["payment_method"] is not None
    assert bank.fields["payment_method"].value == "BANK_TRANSFER"
    assert bank.fields["amount"] is not None
    assert bank.fields["amount"].value == "75.10"
