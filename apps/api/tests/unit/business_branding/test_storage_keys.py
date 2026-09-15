"""Unit tests for tenant-scoped branding storage key parsing and validation."""

from uuid import uuid4

import pytest

from recon_api.modules.business_branding.domain.errors import LogoStorageKeyInvalidError
from recon_api.modules.business_branding.infrastructure.storage import (
    derive_final_logo_storage_key,
    generate_final_logo_key,
    generate_staging_logo_key,
    validate_logo_storage_key,
)


def test_generated_staging_key_round_trips_through_validation() -> None:
    business_id = uuid4()
    key = generate_staging_logo_key(business_id)
    parsed = validate_logo_storage_key(key, expected_business_id=business_id)
    assert parsed.business_id == business_id
    assert parsed.category == "staging"


def test_derive_final_key_from_staging_key() -> None:
    business_id = uuid4()
    staging_key = generate_staging_logo_key(business_id)
    final_key = derive_final_logo_storage_key(staging_key, expected_business_id=business_id)
    assert final_key == generate_final_logo_key(
        business_id,
        object_id=validate_logo_storage_key(
            staging_key, expected_business_id=business_id
        ).object_id,
    )
    assert "/branding/logo/" in final_key


def test_rejects_key_belonging_to_another_business() -> None:
    owner_business_id = uuid4()
    attacker_business_id = uuid4()
    key = generate_staging_logo_key(owner_business_id)

    with pytest.raises(LogoStorageKeyInvalidError):
        validate_logo_storage_key(key, expected_business_id=attacker_business_id)


@pytest.mark.parametrize(
    "malformed_key",
    [
        "business/../../etc/passwd/branding/staging/" + str(uuid4()),
        "business/not-a-uuid/branding/staging/" + str(uuid4()),
        "business/" + str(uuid4()) + "/payments/staging/" + str(uuid4()),  # wrong segment
        "business/" + str(uuid4()) + "/branding/evidence/" + str(uuid4()),  # wrong category
        "business/" + str(uuid4()) + "/branding/staging/not-a-uuid",
        "../../../etc/passwd",
        "",
    ],
)
def test_rejects_malformed_or_path_traversal_keys(malformed_key: str) -> None:
    with pytest.raises(LogoStorageKeyInvalidError):
        validate_logo_storage_key(malformed_key, expected_business_id=uuid4())


def test_finalize_rejects_a_key_already_in_final_category() -> None:
    """A staging-only flow must reject a caller-supplied `logo` category key."""
    business_id = uuid4()
    final_key = generate_final_logo_key(business_id)

    with pytest.raises(LogoStorageKeyInvalidError):
        validate_logo_storage_key(
            final_key,
            expected_business_id=business_id,
            allowed_categories=("staging",),
        )
