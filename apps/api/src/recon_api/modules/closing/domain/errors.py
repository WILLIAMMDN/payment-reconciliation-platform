"""Cash close and position application failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class ShiftAlreadyClosedError(ApplicationError):
    """Raised for a non-replay close against a closed Shift."""

    def __init__(self) -> None:
        super().__init__(
            code="shift_already_closed",
            message="The shift is already closed.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The shift is already closed.",
        )


class CashCloseNotFoundError(ApplicationError):
    """Hide absent and cross-business close snapshots behind one response."""

    def __init__(self) -> None:
        super().__init__(
            code="cash_close_not_found",
            message="The cash close was not found in the active business.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="The cash close was not found in the active business.",
        )
