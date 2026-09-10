"""Real local Tesseract extraction over a synthetic, non-personal receipt."""

import asyncio
import os
from pathlib import Path

import pytest
from recon_api.modules.extraction.domain.parser import normalize_receipt

from recon_worker.ocr.tesseract import TesseractOcrEngine

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.getenv("RUN_WORKER_INTEGRATION_TESTS") != "1",
        reason="set RUN_WORKER_INTEGRATION_TESTS=1 and install Tesseract spa+eng",
    ),
]

_FIXTURE = Path(__file__).parents[1] / "fixtures" / "synthetic_yape_receipt.png"


def test_real_tesseract_reads_synthetic_receipt_and_reports_confidence() -> None:
    async def scenario() -> None:
        engine = TesseractOcrEngine()
        version = await engine.version()
        document = await engine.extract(_FIXTURE.read_bytes(), mime_type="image/png")
        normalized = normalize_receipt(document)

        assert version
        assert document.raw_text
        assert document.tokens
        assert all(-1 <= token.confidence <= 100 for token in document.tokens)
        assert normalized.fields["payment_method"] is not None
        assert normalized.fields["payment_method"].value == "YAPE"
        assert normalized.fields["amount"] is not None
        assert normalized.fields["amount"].value == "50.00"
        assert normalized.fields["operation_code"] is not None
        assert normalized.fields["operation_code"].value == "123456789"
        assert normalized.fields["occurred_at"] is not None
        assert normalized.fields["occurred_at"].value == "2026-09-09T20:10:00"
        assert 0 < normalized.overall_confidence <= 100

    asyncio.run(scenario())
