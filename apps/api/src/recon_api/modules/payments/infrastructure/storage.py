"""S3/MinIO compatible object storage adapter."""

import asyncio
import hashlib
import logging
from dataclasses import dataclass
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
    EvidenceStorageKeyInvalidError,
    EvidenceVerificationFailedError,
)

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class ParsedStorageKey:
    """Parsed and validated components of a tenant- and payment-bound storage key."""

    business_id: UUID
    payment_id: UUID
    category: str
    object_id: UUID


def generate_staging_storage_key(business_id: UUID, payment_id: UUID) -> str:
    """Generate an opaque tenant- and payment-scoped staging storage key."""
    return f"business/{business_id}/payments/{payment_id}/staging/{uuid4()}"


def generate_evidence_storage_key(
    business_id: UUID, payment_id: UUID, object_id: UUID | None = None
) -> str:
    """Generate an opaque tenant- and payment-scoped final immutable evidence storage key."""
    oid = object_id if object_id is not None else uuid4()
    return f"business/{business_id}/payments/{payment_id}/evidence/{oid}"


def derive_final_evidence_storage_key(
    staging_key: str,
    *,
    expected_business_id: UUID,
    expected_payment_id: UUID,
) -> str:
    """Deterministically derive the immutable final storage key from a verified staging key.

    business/{b}/payments/{p}/staging/{object_id} -> business/{b}/payments/{p}/evidence/{object_id}
    """
    parsed = validate_storage_key(
        staging_key,
        expected_business_id=expected_business_id,
        expected_payment_id=expected_payment_id,
        allowed_categories=("staging",),
    )
    return f"business/{parsed.business_id}/payments/{parsed.payment_id}/evidence/{parsed.object_id}"


def generate_storage_key(business_id: UUID, payment_id: UUID, category: str = "staging") -> str:
    """Generate an opaque tenant- and payment-scoped object storage key."""
    return f"business/{business_id}/payments/{payment_id}/{category}/{uuid4()}"


def parse_storage_key(storage_key: str) -> ParsedStorageKey:
    """Parse and strictly validate the format of a storage key.

    Expected format: business/{business_id}/payments/{payment_id}/{category}/{object_id}
    """
    parts = storage_key.strip().split("/")
    if len(parts) != 6:
        raise EvidenceStorageKeyInvalidError
    if parts[0] != "business" or parts[2] != "payments":
        raise EvidenceStorageKeyInvalidError
    if parts[4] not in ("staging", "evidence"):
        raise EvidenceStorageKeyInvalidError

    try:
        business_id = UUID(parts[1])
        payment_id = UUID(parts[3])
        object_id = UUID(parts[5])
    except ValueError as err:
        raise EvidenceStorageKeyInvalidError from err

    return ParsedStorageKey(
        business_id=business_id,
        payment_id=payment_id,
        category=parts[4],
        object_id=object_id,
    )


def validate_storage_key(
    storage_key: str,
    *,
    expected_business_id: UUID,
    expected_payment_id: UUID,
    allowed_categories: tuple[str, ...] = ("staging", "evidence"),
) -> ParsedStorageKey:
    """Central parser/validator: enforces business, payment, and allowed categories."""
    parsed = parse_storage_key(storage_key)
    if parsed.business_id != expected_business_id:
        raise EvidenceStorageKeyInvalidError
    if parsed.payment_id != expected_payment_id:
        raise EvidenceStorageKeyInvalidError
    if parsed.category not in allowed_categories:
        raise EvidenceStorageKeyInvalidError
    return parsed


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
        if settings.s3_auto_provision:
            adapter.provision_storage(allowed_origins=settings.cors_allowed_origins)
        return adapter

    def provision_storage(self, *, allowed_origins: tuple[str, ...] = ()) -> None:
        """Create bucket if needed and configure CORS for authorized web origins.

        Bucket remains private (no public read).
        """
        try:
            self._client.head_bucket(Bucket=self._bucket)
        except ClientError:
            try:
                self._client.create_bucket(Bucket=self._bucket)
            except ClientError as err:
                logger.warning("Could not create bucket %s: %s", self._bucket, err)

        try:
            origins = (
                list(allowed_origins)
                if allowed_origins
                else ["http://localhost:4200", "http://127.0.0.1:4200"]
            )
            cors_config: dict[str, Any] = {
                "CORSRules": [
                    {
                        "AllowedHeaders": ["*"],
                        "AllowedMethods": ["GET", "POST", "PUT", "HEAD"],
                        "AllowedOrigins": origins,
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
            logger.debug("Failed to set bucket CORS: %s", err)

    def ensure_bucket_exists(self) -> None:
        """Backward-compatible alias for explicit provisioning."""
        self.provision_storage()

    def generate_presigned_post(
        self,
        *,
        storage_key: str,
        mime_type: str,
        expires_in_seconds: int,
        max_size_bytes: int = 10 * 1024 * 1024,
    ) -> tuple[str, dict[str, str]]:
        """Generate presigned POST URL and form fields enforcing storage size boundary."""
        fields = {"Content-Type": mime_type}
        conditions: list[Any] = [
            ["content-length-range", 1, max_size_bytes],
            ["eq", "$Content-Type", mime_type],
            {"bucket": self._bucket},
            {"key": storage_key},
        ]
        post_data: dict[str, Any] = self._client.generate_presigned_post(
            Bucket=self._bucket,
            Key=storage_key,
            Fields=fields,
            Conditions=conditions,
            ExpiresIn=expires_in_seconds,
        )
        url: str = post_data["url"]
        post_fields: dict[str, str] = {str(k): str(v) for k, v in post_data["fields"].items()}
        return url, post_fields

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

    async def promote_staging_object(
        self,
        *,
        staging_key: str,
        final_key: str,
    ) -> None:
        """Copy staging object to deterministic immutable final server key.

        Staging object is intentionally NOT deleted here to guarantee retry safety
        if a database transaction fails before commit. Staging cleanup is deferred
        to object lifecycle policies or background cleanup workers.
        """
        copy_source = {"Bucket": self._bucket, "Key": staging_key}
        await asyncio.to_thread(
            self._client.copy_object,
            Bucket=self._bucket,
            CopySource=copy_source,  # type: ignore[arg-type]
            Key=final_key,
        )
