"""CashMovement-specific failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class CashMovementNotFoundError(ApplicationError):
    """Hide absent and cross-business movements behind one response."""

    def __init__(self, movement_id: UUID | None = None) -> None:
        detail = (
            f"Cash movement '{movement_id}' was not found in the active business."
            if movement_id is not None
            else "The cash movement was not found in the active business."
        )
        super().__init__(
            code="cash_movement_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class CashMovementNotReversibleError(ApplicationError):
    """Raised when a target cannot receive a unique linked reversal."""

    def __init__(self) -> None:
        super().__init__(
            code="cash_movement_not_reversible",
            message="The cash movement cannot be reversed.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The cash movement cannot be reversed.",
        )
