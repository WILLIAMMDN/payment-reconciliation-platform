"""Identity and authentication failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class AuthenticationRequiredError(ApplicationError):
    """Raised when a request has no valid identity."""

    def __init__(self, *, message: str = "No valid request identity was provided.") -> None:
        super().__init__(
            code="authentication_required",
            message=message,
            status_code=HTTPStatus.UNAUTHORIZED,
            public_detail="Authentication is required.",
        )
