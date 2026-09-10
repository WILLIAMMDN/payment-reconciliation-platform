"""Port interfaces for payments and storage boundaries."""

from typing import Protocol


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

    async def promote_staging_object(
        self,
        *,
        staging_key: str,
        final_key: str,
    ) -> None:
        """Copy staging object to deterministic final key without deleting staging.

        Staging cleanup is deferred to S3 lifecycle policies or background cleanup worker
        to preserve retry safety if a database transaction fails before commit.
        """
        ...
