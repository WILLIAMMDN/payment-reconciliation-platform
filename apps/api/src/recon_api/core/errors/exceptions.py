"""Framework-independent application errors."""


class ApplicationError(Exception):
    """An internal application failure with a stable, non-sensitive code."""

    def __init__(self, *, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
