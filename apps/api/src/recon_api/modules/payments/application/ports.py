"""Port interfaces for payments and storage boundaries."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class VerifiedObject:
    """Verified object snapshot descriptor returned by storage verification."""

    size_bytes: int
    mime_type: str
    sha256: str
    etag: str

    @property
    def size(self) -> int:
        return self.size_bytes

    @property
    def mime(self) -> str:
        return self.mime_type

    @property
    def source_etag(self) -> str:
        return self.etag


class StoragePort(Protocol):
    """Object storage boundary interface for presigned uploads and verification."""

    def generate_presigned_post(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
        max_size_bytes: int = 10 * 1024 * 1024,
    ) -> tuple[str, dict[str, str]]:
        """Generate presigned POST URL and form fields enforcing storage size boundary."""
        ...

    def generate_presigned_upload_url(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
    ) -> tuple[str, dict[str, str]]:
        """Generate a presigned PUT URL and any required headers for direct client upload."""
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
    ) -> VerifiedObject:
        """Verify object existence, content type, size, and SHA-256 from a GET snapshot."""
        ...

    async def promote_staging_object(
        self,
        *,
        staging_key: str,
        final_key: str,
        source_etag: str | None = None,
    ) -> None:
        """Copy staging object to deterministic final key without deleting staging.

        If source_etag is provided, promotion enforces CopySourceIfMatch to guarantee
        that the staging object was not modified concurrently after server verification.
        Staging cleanup is deferred to S3 lifecycle policies or background cleanup worker
        to preserve retry safety if a database transaction fails before commit.
        """
        ...

    async def download_object(self, *, storage_key: str) -> bytes:
        """Download one private object with server-side credentials."""
        ...
