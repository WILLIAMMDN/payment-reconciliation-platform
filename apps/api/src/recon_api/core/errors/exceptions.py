"""Framework-independent application errors."""

from http import HTTPStatus


class ApplicationError(Exception):
    """An internal application failure with a stable, non-sensitive code."""

    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: HTTPStatus = HTTPStatus.INTERNAL_SERVER_ERROR,
        public_detail: str = "An unexpected error occurred.",
    ) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.public_detail = public_detail
