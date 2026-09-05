"""Business access failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class BusinessAccessDeniedError(ApplicationError):
    """Raised when a user has no membership in the requested business."""

    def __init__(self) -> None:
        super().__init__(
            code="business_access_denied",
            message="The authenticated user has no membership in the requested business.",
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="Access to the requested business is denied.",
        )


class PermissionDeniedError(ApplicationError):
    """Raised when a user's role lacks permission for the requested action."""

    def __init__(
        self,
        *,
        action: str | None = None,
        role: str | None = None,
    ) -> None:
        message = (
            f"Role '{role}' is not authorized to perform action '{action}'."
            if action and role
            else "Operation not permitted for the active role."
        )
        super().__init__(
            code="permission_denied",
            message=message,
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="Operation not permitted for the active role.",
        )
