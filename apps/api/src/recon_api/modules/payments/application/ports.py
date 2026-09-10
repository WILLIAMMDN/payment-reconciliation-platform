"""Port interfaces for payments and storage boundaries."""

from typing import Protocol


class StoragePort(Protocol):
    """Object storage boundary interface for presigned uploads and verification."""

    def generate_presigned_upload_url(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
    ) -> tuple[str, dict[str, str]]:
        """Generate a presigned PUT URL and any required headers for direct client upload."""
        ...

    async def verify_object_and_compute_sha256(
        self,
        *,
        storage_key: str,
        expected_size_bytes: int,
        expected_mime_type: str,
        expected_sha256: str,
    ) -> None:
        """Verify object existence, content type, size, and SHA-256 match."""
        ...
