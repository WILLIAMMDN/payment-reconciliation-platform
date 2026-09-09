"""Sale-specific application failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class SaleNotFoundError(ApplicationError):
    """Hide absent and cross-business sales behind one response."""

    def __init__(self, sale_id: UUID | None = None) -> None:
        detail = (
            f"Sale '{sale_id}' was not found in the active business."
            if sale_id is not None
            else "The sale was not found in the active business."
        )
        super().__init__(
            code="sale_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class SaleNumberConflictError(ApplicationError):
    """Raised for a duplicate Business-scoped sale number."""

    def __init__(self) -> None:
        super().__init__(
            code="sale_number_conflict",
            message="The sale number already exists in the active business.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The sale number already exists in the active business.",
        )
