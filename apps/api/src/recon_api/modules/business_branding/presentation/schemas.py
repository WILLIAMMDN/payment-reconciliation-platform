"""Strict HTTP schemas for the Business Branding module.

Colors, display name, and footer text are true PATCH semantics: a field
omitted from the request body keeps its current value, while a field present
with `null` explicitly clears it. Presence is detected via
`model_fields_set` in the router, not via a plain `is None` check.
"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

MAX_DISPLAY_NAME_LENGTH = 200
MAX_FOOTER_TEXT_LENGTH = 240
HEX_COLOR_PATTERN = r"^#[0-9A-Fa-f]{6}$"


class BusinessLogoRead(BaseModel):
    """A verified logo, exposed only as a short-lived signed URL. Never raw bytes."""

    model_config = ConfigDict(frozen=True)

    url: str
    mime_type: str
    size_bytes: int
    uploaded_at: datetime


class BusinessBrandingRead(BaseModel):
    """The active business's current visual identity."""

    model_config = ConfigDict(frozen=True)

    business_id: UUID
    display_name: str | None
    primary_color: str | None
    secondary_color: str | None
    receipt_footer_text: str | None
    logo: BusinessLogoRead | None
    created_at: datetime | None
    updated_at: datetime | None


class BusinessBrandingUpdateRequest(BaseModel):
    """Partial update; only fields present in the payload are applied."""

    model_config = ConfigDict(extra="forbid")

    display_name: str | None = Field(default=None, max_length=MAX_DISPLAY_NAME_LENGTH)
    primary_color: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)
    secondary_color: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)
    receipt_footer_text: str | None = Field(default=None, max_length=MAX_FOOTER_TEXT_LENGTH)


class LogoUploadIntentRequest(BaseModel):
    """Payload to request a presigned upload URL for a business logo."""

    model_config = ConfigDict(extra="forbid")

    mime_type: Literal["image/jpeg", "image/png", "image/webp"]
    size_bytes: int = Field(gt=0)


class LogoUploadIntentResponse(BaseModel):
    """Presigned upload target returned to the client."""

    model_config = ConfigDict(frozen=True)

    storage_key: str
    upload_url: str
    expires_at: datetime
    required_headers: dict[str, str] = Field(default_factory=dict)


class LogoFinalizeRequest(BaseModel):
    """Payload to finalize and verify an uploaded logo object."""

    model_config = ConfigDict(extra="forbid")

    storage_key: str
    sha256: str = Field(min_length=64, max_length=64, pattern=r"^[0-9a-fA-F]{64}$")
    mime_type: Literal["image/jpeg", "image/png", "image/webp"]
    size_bytes: int = Field(gt=0)
