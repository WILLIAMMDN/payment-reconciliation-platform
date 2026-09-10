"""Infrastructure ports required by evidence extraction."""

from typing import Protocol

from recon_api.modules.extraction.domain.models import OcrDocument


class OcrEngine(Protocol):
    """Extract text and real word confidences from an image."""

    @property
    def name(self) -> str: ...

    async def version(self) -> str: ...

    async def extract(self, payload: bytes, *, mime_type: str) -> OcrDocument: ...


class EvidenceObjectReader(Protocol):
    """Read private immutable evidence with server-side credentials."""

    async def download_object(self, *, storage_key: str) -> bytes: ...
