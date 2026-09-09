"""Stable failures shared by financial commands."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class IdempotencyKeyRequiredError(ApplicationError):
    """Raised when a financial command omits its retry key."""

    def __init__(self) -> None:
        super().__init__(
            code="idempotency_key_required",
            message="A non-empty Idempotency-Key header is required.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="A non-empty Idempotency-Key header is required.",
        )


class IdempotencyConflictError(ApplicationError):
    """Raised when one business-wide key represents a different command."""

    def __init__(self) -> None:
        super().__init__(
            code="idempotency_conflict",
            message="The Idempotency-Key was already used for a different request.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The Idempotency-Key was already used for a different request.",
        )


class IdempotencyStateError(ApplicationError):
    """Raised for an impossible committed in-progress idempotency record."""

    def __init__(self) -> None:
        super().__init__(
            code="internal_error",
            message="An idempotency record has no completed result.",
        )


class ShiftNotOpenError(ApplicationError):
    """Raised when a financial command targets a non-open shift."""

    def __init__(self) -> None:
        super().__init__(
            code="shift_not_open",
            message="The shift is not open.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The shift is not open.",
        )


class CurrencyMismatchError(ApplicationError):
    """Raised when financial currency snapshots would disagree."""

    def __init__(self) -> None:
        super().__init__(
            code="currency_mismatch",
            message="The financial record currency does not match its business and shift.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The currency does not match the active business and shift.",
        )


class InvalidMoneyError(ApplicationError):
    """Raised when an exact amount violates command-specific sign rules."""

    def __init__(self, detail: str = "The money amount is invalid for this operation.") -> None:
        super().__init__(
            code="invalid_money",
            message=detail,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=detail,
        )
