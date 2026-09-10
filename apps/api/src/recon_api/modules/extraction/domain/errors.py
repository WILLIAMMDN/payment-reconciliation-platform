"""Tenant-safe extraction read failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class EvidenceNotFoundError(ApplicationError):
    """Raised without revealing evidence ownership across businesses."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_not_found",
            message="Payment evidence was not found in the active business.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="The payment evidence was not found.",
        )


class ExtractionNotFoundError(ApplicationError):
    """Raised when OCR has not created a durable extraction for the evidence."""

    def __init__(self) -> None:
        super().__init__(
            code="extraction_not_found",
            message="Evidence extraction was not found in the active business.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="The evidence extraction was not found.",
        )
