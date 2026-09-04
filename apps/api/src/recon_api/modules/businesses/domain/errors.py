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
