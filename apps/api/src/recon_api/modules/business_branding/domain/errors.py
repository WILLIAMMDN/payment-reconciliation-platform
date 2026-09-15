"""Business branding command and validation failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class InvalidHexColorError(ApplicationError):
    """Raised when a color is not a strict `#RRGGBB` value."""

    def __init__(self, value: str) -> None:
        super().__init__(
            code="invalid_hex_color",
            message=f"'{value}' is not a valid #RRGGBB color.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="Colors must be a 6-digit hex value like #255DFF.",
        )


class DisplayNameTooLongError(ApplicationError):
    """Raised when the custom display name exceeds the allowed length."""

    def __init__(self, max_length: int) -> None:
        super().__init__(
            code="display_name_too_long",
            message=f"Display name exceeds {max_length} characters.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=f"The display name cannot exceed {max_length} characters.",
        )


class FooterTextTooLongError(ApplicationError):
    """Raised when the receipt footer text exceeds the allowed length."""

    def __init__(self, max_length: int) -> None:
        super().__init__(
            code="footer_text_too_long",
            message=f"Footer text exceeds {max_length} characters.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=f"The footer text cannot exceed {max_length} characters.",
        )


class InvalidLogoMimeTypeError(ApplicationError):
    """Raised when the declared logo MIME type is not an allowed raster format."""

    def __init__(self, mime_type: str) -> None:
        super().__init__(
            code="invalid_logo_mime_type",
            message=f"MIME type '{mime_type}' is not supported for a logo.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="Logo must be JPEG, PNG, or WebP.",
        )


class LogoPayloadTooLargeError(ApplicationError):
    """Raised when the declared logo size exceeds the maximum allowed."""

    def __init__(self, size_bytes: int, max_bytes: int) -> None:
        super().__init__(
            code="logo_payload_too_large",
            message=f"Logo size {size_bytes} exceeds {max_bytes} byte limit.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The logo file exceeds the maximum allowed size of 2 MiB.",
        )


class LogoStorageKeyInvalidError(ApplicationError):
    """Raised when a storage key is malformed or references another tenant."""

    def __init__(self) -> None:
        super().__init__(
            code="invalid_logo_storage_key",
            message="The storage key is invalid or belongs to another business.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The storage key is invalid.",
        )


class LogoObjectNotFoundError(ApplicationError):
    """Raised when the uploaded object is not present in storage."""

    def __init__(self) -> None:
        super().__init__(
            code="logo_object_not_found",
            message="The uploaded logo object was not found in storage.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The uploaded logo was not found. Please upload it again.",
        )


class LogoVerificationFailedError(ApplicationError):
    """Raised when size, declared MIME type, or SHA-256 fails verification."""

    def __init__(self, reason: str) -> None:
        super().__init__(
            code="logo_verification_failed",
            message=f"Logo verification failed: {reason}",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=f"Logo verification failed: {reason}",
        )


class LogoMimeSpoofedError(ApplicationError):
    """Raised when the actual file bytes do not match the declared MIME type."""

    def __init__(self) -> None:
        super().__init__(
            code="logo_mime_spoofed",
            message="The uploaded file's real content does not match its declared MIME type.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="The uploaded file is not a valid image of the declared type.",
        )
