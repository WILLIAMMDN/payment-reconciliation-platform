"""Port interface for the business branding logo storage boundary."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class VerifiedLogoObject:
    """Verified object snapshot returned by storage verification.

    `header_bytes` carries only the first bytes of the object (enough to
    sniff a raster image signature) so the domain layer can detect a
    MIME-spoofed upload without a second round trip to storage.
    """

    size_bytes: int
    declared_mime_type: str
    sha256: str
    etag: str
    header_bytes: bytes


class BrandingStoragePort(Protocol):
    """Object storage boundary for presigned logo uploads and verification."""

    def generate_presigned_upload_url(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
    ) -> tuple[str, dict[str, str]]:
        """Generate a presigned PUT URL and required headers for direct client upload."""
        ...

    def generate_presigned_read_url(
        self,
        *,
        storage_key: str,
        expires_in_seconds: int,
    ) -> str:
        """Generate a short-lived GET-only URL for one private final object."""
        ...

    async def verify_object_and_compute_sha256(
        self,
        *,
        storage_key: str,
        expected_size_bytes: int,
        expected_mime_type: str,
        expected_sha256: str,
    ) -> VerifiedLogoObject:
        """Verify object existence, content type, size, and SHA-256 from a GET snapshot."""
        ...

    async def promote_staging_object(
        self,
        *,
        staging_key: str,
        final_key: str,
        source_etag: str | None = None,
    ) -> None:
        """Copy the staging object to its deterministic immutable final key."""
        ...
