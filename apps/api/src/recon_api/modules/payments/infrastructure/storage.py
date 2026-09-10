"""S3/MinIO compatible object storage adapter."""

import asyncio
import hashlib
import logging
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

if TYPE_CHECKING:
    from mypy_boto3_s3.client import S3Client

from recon_api.core.config.settings import Settings
from recon_api.modules.payments.application.ports import StoragePort
from recon_api.modules.payments.domain.errors import (
    EvidenceObjectNotFoundError,
    EvidenceVerificationFailedError,
)

logger = logging.getLogger(__name__)


def generate_storage_key(business_id: UUID) -> str:
    """Generate an opaque tenant-scoped object storage key."""
    return f"business/{business_id}/evidence/{uuid4()}"


class S3CompatibleStorageAdapter(StoragePort):
    """Storage adapter implementing StoragePort over S3-compatible APIs."""

    def __init__(
        self,
        *,
        endpoint_url: str,
        region: str,
        bucket: str,
        access_key: str,
        secret_key: str,
    ) -> None:
        self._bucket = bucket
        client: Any = boto3.client(
            "s3",
            endpoint_url=endpoint_url,
            region_name=region,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
            ),
        )
        self._client: S3Client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> "S3CompatibleStorageAdapter":
        adapter = cls(
            endpoint_url=settings.s3_endpoint_url,
            region=settings.s3_region,
            bucket=settings.s3_bucket,
            access_key=settings.s3_access_key,
            secret_key=settings.s3_secret_key,
        )
        adapter.ensure_bucket_exists()
        return adapter

    def ensure_bucket_exists(self) -> None:
        """Create bucket and configure CORS if needed for local development / testing."""
        try:
            self._client.head_bucket(Bucket=self._bucket)
        except ClientError:
            try:
                self._client.create_bucket(Bucket=self._bucket)
            except ClientError as err:
                logger.warning("Could not create bucket %s: %s", self._bucket, err)

        try:
            cors_config: dict[str, Any] = {
                "CORSRules": [
                    {
                        "AllowedHeaders": ["*"],
                        "AllowedMethods": ["GET", "PUT", "HEAD"],
                        "AllowedOrigins": ["*"],
                        "ExposeHeaders": ["ETag"],
                        "MaxAgeSeconds": 3600,
                    }
                ]
            }
            self._client.put_bucket_cors(
                Bucket=self._bucket,
                CORSConfiguration=cors_config,  # type: ignore[arg-type]
            )
        except Exception as err:
            logger.debug("Failed to set bucket CORS (may not be supported): %s", err)

    def generate_presigned_upload_url(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
    ) -> tuple[str, dict[str, str]]:
        """Generate a presigned PUT URL and required headers."""
        params = {
            "Bucket": self._bucket,
            "Key": storage_key,
            "ContentType": mime_type,
        }
        url: str = self._client.generate_presigned_url(
            ClientMethod="put_object",
            Params=params,
            ExpiresIn=expires_in_seconds,
        )
        return url, {"Content-Type": mime_type}

    async def verify_object_and_compute_sha256(
        self,
        *,
        storage_key: str,
        expected_size_bytes: int,
        expected_mime_type: str,
        expected_sha256: str,
    ) -> None:
        """Verify object existence, metadata, and compute streaming SHA-256."""
        try:
            head = await asyncio.to_thread(
                self._client.head_object,
                Bucket=self._bucket,
                Key=storage_key,
            )
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code")
            if code in ("404", "NoSuchKey", "NotFound"):
                raise EvidenceObjectNotFoundError from e
            raise EvidenceVerificationFailedError(f"Storage error: {code}") from e

        content_length = int(head.get("ContentLength", 0))
        if content_length != expected_size_bytes:
            raise EvidenceVerificationFailedError(
                f"Size mismatch: expected {expected_size_bytes}, got {content_length}"
            )

        content_type = head.get("ContentType")
        if content_type and content_type != expected_mime_type:
            raise EvidenceVerificationFailedError(
                f"MIME type mismatch: expected {expected_mime_type}, got {content_type}"
            )

        def _stream_hash() -> str:
            response = self._client.get_object(Bucket=self._bucket, Key=storage_key)
            hasher = hashlib.sha256()
            body = response["Body"]
            for chunk in iter(lambda: body.read(64 * 1024), b""):
                hasher.update(chunk)
            return hasher.hexdigest()

        computed_hash = await asyncio.to_thread(_stream_hash)
        if computed_hash.lower() != expected_sha256.lower():
            raise EvidenceVerificationFailedError(
                f"SHA-256 mismatch: expected {expected_sha256}, got {computed_hash}"
            )
