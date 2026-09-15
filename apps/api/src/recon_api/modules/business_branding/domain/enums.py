"""Business branding vocabulary."""

from enum import StrEnum


class AllowedLogoMimeType(StrEnum):
    """Raster formats accepted for a business logo.

    SVG is intentionally excluded: it can carry embedded scripts and is an
    XSS vector when later rendered on receipts, reports, or previews.
    """

    JPEG = "image/jpeg"
    PNG = "image/png"
    WEBP = "image/webp"
