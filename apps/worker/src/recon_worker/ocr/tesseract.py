"""Local Tesseract 5 OCR engine adapter."""

import asyncio
import csv
import os
import tempfile
from collections import defaultdict
from pathlib import Path

from recon_api.modules.extraction.domain.models import (
    ExtractionErrorCode,
    OcrDocument,
    OcrToken,
    PermanentExtractionError,
)


class TesseractOcrEngine:
    """Run the local Tesseract CLI and preserve its word confidences."""

    name = "tesseract"

    def __init__(
        self,
        *,
        binary: str = "tesseract",
        languages: str = "spa+eng",
        page_segmentation_mode: int = 6,
        timeout_seconds: float = 30.0,
    ) -> None:
        self._binary = binary
        self._languages = languages
        self._page_segmentation_mode = page_segmentation_mode
        self._timeout_seconds = timeout_seconds
        self._version: str | None = None

    async def version(self) -> str:
        """Return the real installed engine version, cached after the first process."""
        if self._version is not None:
            return self._version
        stdout, _ = await self._run(self._binary, "--version")
        first_line = stdout.decode("utf-8", errors="replace").splitlines()
        if not first_line:
            raise PermanentExtractionError(
                ExtractionErrorCode.OCR_ENGINE_UNAVAILABLE,
                "Tesseract did not report its version",
            )
        parts = first_line[0].split()
        self._version = parts[1] if len(parts) > 1 else first_line[0].strip()
        return self._version

    async def extract(self, payload: bytes, *, mime_type: str) -> OcrDocument:
        """Return word-level TSV observations without inventing confidence values."""
        suffix = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
        }.get(mime_type, ".img")
        descriptor, temporary_name = tempfile.mkstemp(prefix="recon-ocr-", suffix=suffix)
        os.close(descriptor)
        temporary_path = Path(temporary_name)
        try:
            await asyncio.to_thread(temporary_path.write_bytes, payload)
            stdout, _ = await self._run(
                self._binary,
                str(temporary_path),
                "stdout",
                "-l",
                self._languages,
                "--psm",
                str(self._page_segmentation_mode),
                "tsv",
            )
        finally:
            temporary_path.unlink(missing_ok=True)
        return self._parse_tsv(stdout.decode("utf-8", errors="replace"))

    async def _run(self, *command: str) -> tuple[bytes, bytes]:
        try:
            process = await asyncio.create_subprocess_exec(
                *command,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
        except FileNotFoundError as error:
            raise PermanentExtractionError(
                ExtractionErrorCode.OCR_ENGINE_UNAVAILABLE,
                "Tesseract executable is unavailable",
            ) from error
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(), timeout=self._timeout_seconds
            )
        except TimeoutError as error:
            process.kill()
            await process.communicate()
            raise PermanentExtractionError(
                ExtractionErrorCode.OCR_TIMEOUT,
                "Tesseract exceeded its processing timeout",
            ) from error
        if process.returncode != 0:
            raise PermanentExtractionError(
                ExtractionErrorCode.OCR_ENGINE_ERROR,
                f"Tesseract exited with status {process.returncode}",
            )
        return stdout, stderr

    @staticmethod
    def _parse_tsv(tsv: str) -> OcrDocument:
        tokens: list[OcrToken] = []
        grouped: dict[tuple[int, int, int, int], list[str]] = defaultdict(list)
        for row in csv.DictReader(tsv.splitlines(), delimiter="\t"):
            text = (row.get("text") or "").strip()
            if row.get("level") != "5" or not text:
                continue
            try:
                confidence = round(float(row.get("conf", "-1")))
                token = OcrToken(
                    text=text,
                    confidence=max(-1, min(100, confidence)),
                    page=int(row.get("page_num", "0")),
                    block=int(row.get("block_num", "0")),
                    paragraph=int(row.get("par_num", "0")),
                    line=int(row.get("line_num", "0")),
                )
            except (TypeError, ValueError):
                continue
            tokens.append(token)
            if token.confidence >= 0:
                grouped[(token.page, token.block, token.paragraph, token.line)].append(token.text)
        raw_text = "\n".join(" ".join(words) for words in grouped.values())
        return OcrDocument(raw_text=raw_text, tokens=tuple(tokens))
