"""Shift domain and application failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class ActiveShiftAlreadyExistsError(ApplicationError):
    """Raised when attempting to open a shift on a register that already has an active shift."""

    def __init__(self, register_id: UUID) -> None:
        detail = f"An active shift is already open on register '{register_id}'."
        super().__init__(
            code="active_shift_already_exists",
            message=detail,
            status_code=HTTPStatus.CONFLICT,
            public_detail=detail,
        )


class ShiftNotFoundError(ApplicationError):
    """Raised when the requested shift does not exist within the active business context."""

    def __init__(self, shift_id: UUID | None = None) -> None:
        detail = (
            f"Shift '{shift_id}' was not found in the active business."
            if shift_id
            else "The requested shift was not found in the active business."
        )
        super().__init__(
            code="shift_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class RegisterNotFoundInBusinessError(ApplicationError):
    """Raised when the register specified for a shift does not belong to the active business."""

    def __init__(self, register_id: UUID) -> None:
        detail = f"Register '{register_id}' was not found in the active business."
        super().__init__(
            code="register_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class InvalidOpeningCashError(ApplicationError):
    """Raised when opening cash is negative or invalid."""

    def __init__(self, message: str = "Opening cash must be non-negative.") -> None:
        super().__init__(
            code="invalid_opening_cash",
            message=message,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=message,
        )
