"""Payment and evidence command failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class SaleAlreadyAllocatedError(ApplicationError):
    """Raised when an operation would create a second allocation for a Sale."""

    def __init__(self) -> None:
        super().__init__(
            code="sale_already_allocated",
            message="The sale already has a payment allocation.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The sale already has a payment allocation.",
        )


class PaymentAmountMismatchError(ApplicationError):
    """Raised when payment tender does not exactly pay the selected Sale."""

    def __init__(self) -> None:
        super().__init__(
            code="payment_amount_mismatch",
            message="The payment amount must equal the sale total.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The payment amount must equal the sale total.",
        )


class PaymentNotFoundError(ApplicationError):
    """Raised when the target payment is not found in the active business."""

    def __init__(self, payment_id: UUID | None = None) -> None:
        super().__init__(
            code="payment_not_found",
            message=f"Payment {payment_id} not found." if payment_id else "Payment not found.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="The payment was not found.",
        )


class StandaloneCashPaymentNotAllowedError(ApplicationError):
    """Raised when QUICK_CAPTURE attempts to create a physical cash fact."""

    def __init__(self) -> None:
        super().__init__(
            code="standalone_cash_not_allowed",
            message="Standalone quick capture supports digital payment methods only.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="Standalone quick capture supports digital payment methods only.",
        )


class ClientCaptureConflictError(ApplicationError):
    """Raised when a stable client capture identifier is reused incompatibly."""

    def __init__(self) -> None:
        super().__init__(
            code="client_capture_conflict",
            message="The client capture identifier is already bound to another payload.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The client capture identifier is already in use.",
        )


class InvalidDigitalSummaryPeriodError(ApplicationError):
    """Raised for unbounded, inverted, or timezone-ambiguous summary periods."""

    def __init__(self, detail: str) -> None:
        super().__init__(
            code="invalid_digital_summary_period",
            message=detail,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=detail,
        )


class InvalidPaymentAmountError(ApplicationError):
    """Raised when a payment declaration is not strictly positive."""

    def __init__(self) -> None:
        super().__init__(
            code="invalid_payment_amount",
            message="Payment amount must be greater than zero.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="Payment amount must be greater than zero.",
        )


class EvidenceNotAllowedForCashError(ApplicationError):
    """Raised when upload intent or evidence is requested for a CASH payment."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_not_allowed_for_cash",
            message="Payment evidence is not allowed for cash payments.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="Payment evidence is not allowed for cash payments.",
        )


class InvalidEvidenceMimeTypeError(ApplicationError):
    """Raised when evidence MIME type is not allowed."""

    def __init__(self, mime_type: str) -> None:
        super().__init__(
            code="invalid_mime_type",
            message=f"MIME type '{mime_type}' is not supported.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=(
                "MIME type is not supported. Supported: image/jpeg, image/png, image/webp."
            ),
        )


class EvidencePayloadTooLargeError(ApplicationError):
    """Raised when evidence file size exceeds 10 MiB limit."""

    def __init__(self, size_bytes: int) -> None:
        super().__init__(
            code="evidence_payload_too_large",
            message=f"File size {size_bytes} exceeds 10 MiB limit.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="File size exceeds maximum allowed size of 10 MiB.",
        )


class EvidenceStorageKeyInvalidError(ApplicationError):
    """Raised when storage key format is invalid or references another tenant."""

    def __init__(self) -> None:
        super().__init__(
            code="invalid_storage_key",
            message="The storage key is invalid or belongs to another business.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The storage key is invalid.",
        )


class EvidenceObjectNotFoundError(ApplicationError):
    """Raised when the object does not exist in object storage."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_object_not_found",
            message="The evidence object was not found in storage.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The evidence object was not found in storage.",
        )


class EvidenceVerificationFailedError(ApplicationError):
    """Raised when size, mime type, or sha256 checksum fails verification."""

    def __init__(self, reason: str) -> None:
        super().__init__(
            code="evidence_verification_failed",
            message=f"Evidence verification failed: {reason}",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=f"Evidence verification failed: {reason}",
        )


class EvidenceAlreadyFinalizedError(ApplicationError):
    """Raised when evidence for this staging object or storage key is already finalized."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_already_finalized",
            message="Evidence for this storage key has already been finalized.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="Evidence for this storage key has already been finalized.",
        )


class EvidenceReviewNotAllowedError(ApplicationError):
    """Raised when evidence has no trustworthy, terminal OCR result to review."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_review_not_allowed",
            message="The evidence is not eligible for human review.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The evidence is not eligible for human review.",
        )


class EvidenceViewNotAllowedError(ApplicationError):
    """Raised when the persisted object reference is not a trusted final key."""

    def __init__(self) -> None:
        super().__init__(
            code="evidence_view_not_allowed",
            message="The evidence object is not available for secure viewing.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The evidence object is not available for secure viewing.",
        )
