"""Pure invitation token, email, and lifecycle rules."""

import hashlib
import secrets
from datetime import datetime

from recon_api.modules.businesses.domain.enums import InvitationStatus
from recon_api.modules.identity_access.domain.entities import normalize_email

INVITATION_TOKEN_BYTES = 32


def generate_invitation_token() -> str:
    """Generate a URL-safe token carrying 256 bits of cryptographic entropy."""
    return secrets.token_urlsafe(INVITATION_TOKEN_BYTES)


def hash_invitation_token(token: str) -> str:
    """Return the one-way representation used for lookup and persistence."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def normalize_invitation_email(value: str) -> str:
    """Normalize and minimally validate an email at the API trust boundary."""
    normalized = normalize_email(value)
    local, separator, domain = normalized.partition("@")
    if (
        not separator
        or normalized.count("@") != 1
        or not local
        or not domain
        or "." not in domain
        or len(normalized) > 320
        or any(character.isspace() for character in normalized)
    ):
        raise ValueError("A valid email address is required.")
    return normalized


def mask_invitation_email(email: str) -> str:
    """Mask a normalized invitation email for unauthenticated public preview.

    Only enough of the local part survives to help the intended recipient
    recognize their own address; the full email is never exposed before the
    accepting account's authenticated email is verified to match it.
    """
    local, _, domain = email.partition("@")
    masked_local = f"{local[0]}***" if len(local) <= 2 else f"{local[0]}***{local[-1]}"
    return f"{masked_local}@{domain}"


def effective_invitation_status(
    *, status: InvitationStatus, expires_at: datetime, now: datetime
) -> InvitationStatus:
    """Project elapsed pending invitations as expired."""
    if status is InvitationStatus.PENDING and expires_at <= now:
        return InvitationStatus.EXPIRED
    return status
