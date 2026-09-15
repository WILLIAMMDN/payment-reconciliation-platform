"""Pure validation and normalization rules for business branding fields.

No framework, ORM, or storage imports belong here.
"""

import re

from recon_api.modules.business_branding.domain.enums import AllowedLogoMimeType
from recon_api.modules.business_branding.domain.errors import (
    DisplayNameTooLongError,
    FooterTextTooLongError,
    InvalidHexColorError,
)

MAX_DISPLAY_NAME_LENGTH = 200
MAX_FOOTER_TEXT_LENGTH = 240
MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024  # Logos are small; 2 MiB is generous for a raster mark.

_HEX_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")

# Magic-byte signatures for the only raster formats accepted for a logo.
# Declared Content-Type is attacker-controlled at upload time, so the final
# verification step must sniff real bytes rather than trust the header alone.
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_JPEG_SIGNATURE = b"\xff\xd8\xff"


def normalize_display_name(value: str | None) -> str | None:
    """Trim and validate an optional custom display name, or None to clear it."""
    if value is None:
        return None
    trimmed = value.strip()
    if not trimmed:
        return None
    if len(trimmed) > MAX_DISPLAY_NAME_LENGTH:
        raise DisplayNameTooLongError(MAX_DISPLAY_NAME_LENGTH)
    return trimmed


def normalize_footer_text(value: str | None) -> str | None:
    """Trim and validate optional short receipt/report footer text."""
    if value is None:
        return None
    trimmed = value.strip()
    if not trimmed:
        return None
    if len(trimmed) > MAX_FOOTER_TEXT_LENGTH:
        raise FooterTextTooLongError(MAX_FOOTER_TEXT_LENGTH)
    return trimmed


def normalize_hex_color(value: str | None) -> str | None:
    """Validate a strict `#RRGGBB` color, or None to clear it.

    Rejects CSS names, `rgb()`/`hsl()` functions, short 3-digit hex, alpha
    channels, and anything else that is not a plain 6-digit hex triplet.
    """
    if value is None:
        return None
    trimmed = value.strip()
    if not trimmed:
        return None
    if not _HEX_COLOR_PATTERN.match(trimmed):
        raise InvalidHexColorError(value)
    return trimmed.upper()


def sniff_logo_mime_type(header_bytes: bytes) -> AllowedLogoMimeType | None:
    """Identify a raster image format from its leading bytes, or None if unrecognized.

    WebP starts with a 12-byte `RIFF....WEBP` container header.
    """
    if header_bytes.startswith(_PNG_SIGNATURE):
        return AllowedLogoMimeType.PNG
    if header_bytes.startswith(_JPEG_SIGNATURE):
        return AllowedLogoMimeType.JPEG
    if len(header_bytes) >= 12 and header_bytes[0:4] == b"RIFF" and header_bytes[8:12] == b"WEBP":
        return AllowedLogoMimeType.WEBP
    return None
