"""Extraction response compatibility tests."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest

from recon_api.modules.extraction.presentation.schemas import EvidenceExtractionRead


@pytest.mark.parametrize("engine", ["tesseract", "ocr.space"])
def test_extraction_read_accepts_historical_and_external_engines(engine: str) -> None:
    result = EvidenceExtractionRead.model_validate(
        {
            "evidence_id": uuid4(),
            "status": "EXTRACTED",
            "engine": engine,
            "engine_version": "1",
            "fields": {},
            "overall_confidence": 90,
            "error_code": None,
            "created_at": datetime.now(UTC),
            "completed_at": datetime.now(UTC),
        }
    )

    assert result.engine == engine
