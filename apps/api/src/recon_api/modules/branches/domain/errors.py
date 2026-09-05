"""Branch domain and application failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class BranchNotFoundError(ApplicationError):
    """Raised when the requested branch does not exist within the active business context."""

    def __init__(self, branch_id: UUID | None = None) -> None:
        detail = (
            f"Branch '{branch_id}' was not found in the active business."
            if branch_id
            else "The requested branch was not found in the active business."
        )
        super().__init__(
            code="branch_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )
