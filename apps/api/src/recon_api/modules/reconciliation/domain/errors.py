"""Stable reconciliation read failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class ReconciliationNotFoundError(ApplicationError):
    """Raised when a Shift has no completed reconciliation snapshot."""

    def __init__(self) -> None:
        super().__init__(
            code="reconciliation_not_found",
            message="No completed reconciliation exists for the requested shift.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="No completed reconciliation exists for the requested shift.",
        )
