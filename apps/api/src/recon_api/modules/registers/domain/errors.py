"""Register domain and application failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class RegisterNotFoundError(ApplicationError):
    """Raised when the requested register does not exist within the active business context."""

    def __init__(self, register_id: UUID | None = None) -> None:
        detail = (
            f"Register '{register_id}' was not found in the active business."
            if register_id
            else "The requested register was not found in the active business."
        )
        super().__init__(
            code="register_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class RegisterCodeAlreadyExistsError(ApplicationError):
    """Raised when a register with the same code already exists for the business."""

    def __init__(self, code: str) -> None:
        detail = f"A register with code '{code}' already exists in this business."
        super().__init__(
            code="register_code_already_exists",
            message=detail,
            status_code=HTTPStatus.CONFLICT,
            public_detail=detail,
        )


class BranchNotFoundInBusinessError(ApplicationError):
    """Raised when the branch specified for a register does not belong to the active business."""

    def __init__(self, branch_id: UUID) -> None:
        detail = f"Branch '{branch_id}' was not found in the active business."
        super().__init__(
            code="branch_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class BranchNotActiveError(ApplicationError):
    """Raised when a Register operation targets an inactive Branch."""

    def __init__(self, branch_id: UUID) -> None:
        detail = f"Branch '{branch_id}' is inactive."
        super().__init__(
            code="branch_not_active",
            message=detail,
            status_code=HTTPStatus.CONFLICT,
            public_detail=detail,
        )


class RegisterHasOpenShiftError(ApplicationError):
    """Raised when deactivation would strand an open Shift."""

    def __init__(self, register_id: UUID) -> None:
        detail = f"Register '{register_id}' has an open shift."
        super().__init__(
            code="register_has_open_shift",
            message=detail,
            status_code=HTTPStatus.CONFLICT,
            public_detail=detail,
        )
