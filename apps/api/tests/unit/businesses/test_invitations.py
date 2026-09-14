"""Unit coverage for invitation bearer-token and normalization rules."""

from datetime import UTC, datetime, timedelta

import pytest

from recon_api.modules.businesses.domain.enums import InvitationStatus
from recon_api.modules.businesses.domain.invitations import (
    effective_invitation_status,
    generate_invitation_token,
    hash_invitation_token,
    mask_invitation_email,
    normalize_invitation_email,
)


def test_invitation_tokens_are_random_and_hash_to_fixed_one_way_values() -> None:
    first = generate_invitation_token()
    second = generate_invitation_token()

    assert first != second
    assert len(first) >= 32
    assert len(hash_invitation_token(first)) == 64
    assert hash_invitation_token(first) != first
    assert hash_invitation_token(first) == hash_invitation_token(first)


def test_invitation_email_is_normalized_for_identity_matching() -> None:
    assert normalize_invitation_email("  Person@Example.COM ") == "person@example.com"


@pytest.mark.parametrize(
    "email",
    ["", "missing-at.example.com", "x@localhost", "a @b.com", "a@b@c.example"],
)
def test_invalid_invitation_email_is_rejected(email: str) -> None:
    with pytest.raises(ValueError, match="valid email"):
        normalize_invitation_email(email)


@pytest.mark.parametrize(
    ("email", "expected"),
    [
        ("person@example.com", "p***n@example.com"),
        ("ab@example.com", "a***@example.com"),
        ("a@example.com", "a***@example.com"),
        ("jo@example.com", "j***@example.com"),
    ],
)
def test_invitation_email_is_masked_for_public_preview(email: str, expected: str) -> None:
    assert mask_invitation_email(email) == expected
    assert email not in mask_invitation_email(email)


def test_elapsed_pending_invitation_projects_as_expired() -> None:
    now = datetime.now(UTC)
    assert (
        effective_invitation_status(
            status=InvitationStatus.PENDING,
            expires_at=now - timedelta(seconds=1),
            now=now,
        )
        is InvitationStatus.EXPIRED
    )
    assert (
        effective_invitation_status(
            status=InvitationStatus.REVOKED,
            expires_at=now - timedelta(seconds=1),
            now=now,
        )
        is InvitationStatus.REVOKED
    )
