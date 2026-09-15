"""S3/MinIO compatible object storage adapter for business branding logos.

Deliberately kept independent from `modules.payments.infrastructure.storage`:
each module owns its infrastructure layer, and the branding bucket/namespace
must stay separate from `payment-evidence` per storage policy. The two
adapters happen to call the same S3-compatible API because that is the one
piece of shared infrastructure (MinIO/S3), not because logic was duplicated.
"""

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
from recon_api.modules.business_branding.application.ports import (
    BrandingStoragePort,
    VerifiedLogoObject,
)
from recon_api.modules.business_branding.domain.errors import (
    LogoObjectNotFoundError,
    LogoStorageKeyInvalidError,
    LogoVerificationFailedError,
)

logger = logging.getLogger(__name__)

_HEADER_PEEK_BYTES = 16  # Enough to sniff PNG/JPEG/WEBP signatures.


@dataclass(frozen=True, slots=True)
class ParsedLogoStorageKey:
    """Parsed and validated components of a tenant-bound logo storage key."""

    business_id: UUID
    category: str
    object_id: UUID


def generate_staging_logo_key(business_id: UUID) -> str:
    """Generate an opaque tenant-scoped staging storage key for a logo upload."""
    return f"business/{business_id}/branding/staging/{uuid4()}"


def generate_final_logo_key(business_id: UUID, object_id: UUID | None = None) -> str:
    """Generate an opaque tenant-scoped final immutable logo storage key."""
    oid = object_id if object_id is not None else uuid4()
    return f"business/{business_id}/branding/logo/{oid}"


def parse_logo_storage_key(storage_key: str) -> ParsedLogoStorageKey:
    """Parse and strictly validate a branding storage key.

    Expected format: business/{business_id}/branding/{category}/{object_id}
    """
    parts = storage_key.strip().split("/")
    if len(parts) != 5:
        raise LogoStorageKeyInvalidError
    if parts[0] != "business" or parts[2] != "branding":
        raise LogoStorageKeyInvalidError
    if parts[3] not in ("staging", "logo"):
        raise LogoStorageKeyInvalidError

    try:
        business_id = UUID(parts[1])
        object_id = UUID(parts[4])
    except ValueError as err:
        raise LogoStorageKeyInvalidError from err

    return ParsedLogoStorageKey(business_id=business_id, category=parts[3], object_id=object_id)


def validate_logo_storage_key(
    storage_key: str,
    *,
    expected_business_id: UUID,
    allowed_categories: tuple[str, ...] = ("staging", "logo"),
) -> ParsedLogoStorageKey:
    """Central parser/validator: enforces owning business and allowed categories.

    This is the boundary that prevents path traversal and cross-tenant object
    access: a caller cannot finalize or reference a key outside its own
    `business/{business_id}/branding/...` namespace.
    """
    parsed = parse_logo_storage_key(storage_key)
    if parsed.business_id != expected_business_id:
        raise LogoStorageKeyInvalidError
    if parsed.category not in allowed_categories:
        raise LogoStorageKeyInvalidError
    return parsed


def derive_final_logo_storage_key(
    staging_key: str,
    *,
    expected_business_id: UUID,
) -> str:
    """Deterministically derive the immutable final key from a verified staging key."""
    parsed = validate_logo_storage_key(
        staging_key,
        expected_business_id=expected_business_id,
        allowed_categories=("staging",),
    )
    return generate_final_logo_key(parsed.business_id, parsed.object_id)


class S3CompatibleBrandingStorageAdapter(BrandingStoragePort):
    """Storage adapter implementing BrandingStoragePort over S3-compatible APIs."""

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
    def from_settings(cls, settings: Settings) -> "S3CompatibleBrandingStorageAdapter":
        adapter = cls(
            endpoint_url=settings.s3_endpoint_url,
            region=settings.s3_region,
            bucket=settings.s3_branding_bucket,
            access_key=settings.s3_access_key,
            secret_key=settings.s3_secret_key,
        )
        if settings.s3_auto_provision:
            adapter.provision_storage(allowed_origins=settings.cors_allowed_origins)
        return adapter

    def provision_storage(self, *, allowed_origins: tuple[str, ...] = ()) -> None:
        """Create the branding bucket if needed and configure CORS. Never public."""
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
                        "AllowedMethods": ["GET", "PUT", "HEAD"],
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

    def generate_presigned_read_url(
        self,
        *,
        storage_key: str,
        expires_in_seconds: int,
    ) -> str:
        """Generate a GET-only URL without exposing bucket credentials or write capability."""
        url: str = self._client.generate_presigned_url(
            ClientMethod="get_object",
            Params={"Bucket": self._bucket, "Key": storage_key},
            ExpiresIn=expires_in_seconds,
            HttpMethod="GET",
        )
        return url

    async def verify_object_and_compute_sha256(
        self,
        *,
        storage_key: str,
        expected_size_bytes: int,
        expected_mime_type: str,
        expected_sha256: str,
    ) -> VerifiedLogoObject:
        """Verify object metadata, capture header bytes, and compute streaming SHA-256."""

        def _get_and_verify() -> VerifiedLogoObject:
            try:
                response = self._client.get_object(Bucket=self._bucket, Key=storage_key)
            except ClientError as e:
                code = e.response.get("Error", {}).get("Code")
                if code in ("404", "NoSuchKey", "NotFound"):
                    raise LogoObjectNotFoundError from e
                raise LogoVerificationFailedError(f"Storage error: {code}") from e

            content_length = int(response.get("ContentLength", 0))
            if content_length != expected_size_bytes:
                raise LogoVerificationFailedError(
                    f"Size mismatch: expected {expected_size_bytes}, got {content_length}"
                )

            content_type = response.get("ContentType")
            if content_type and content_type != expected_mime_type:
                raise LogoVerificationFailedError(
                    f"MIME type mismatch: expected {expected_mime_type}, got {content_type}"
                )

            etag = response.get("ETag", "").strip()
            if not etag:
                raise LogoVerificationFailedError("Storage object missing ETag.")

            hasher = hashlib.sha256()
            bytes_read = 0
            header_bytes = b""
            with response["Body"] as body:
                for chunk in iter(lambda: body.read(64 * 1024), b""):
                    if not header_bytes:
                        header_bytes = chunk[:_HEADER_PEEK_BYTES]
                    hasher.update(chunk)
                    bytes_read += len(chunk)

            if bytes_read != expected_size_bytes:
                raise LogoVerificationFailedError(
                    f"Size mismatch: expected {expected_size_bytes}, got {bytes_read}"
                )

            computed_hash = hasher.hexdigest()
            if computed_hash.lower() != expected_sha256.lower():
                raise LogoVerificationFailedError(
                    f"SHA-256 mismatch: expected {expected_sha256}, got {computed_hash}"
                )

            return VerifiedLogoObject(
                size_bytes=content_length,
                declared_mime_type=content_type or expected_mime_type,
                sha256=computed_hash.lower(),
                etag=etag,
                header_bytes=header_bytes,
            )

        return await asyncio.to_thread(_get_and_verify)

    async def promote_staging_object(
        self,
        *,
        staging_key: str,
        final_key: str,
        source_etag: str | None = None,
    ) -> None:
        """Copy staging object to its deterministic immutable final key.

        Staging object is intentionally NOT deleted here, mirroring the
        payments evidence adapter: cleanup is deferred to storage lifecycle
        policies so a failed database commit never loses the only copy.
        """
        copy_source = {"Bucket": self._bucket, "Key": staging_key}
        kwargs: dict[str, Any] = {
            "Bucket": self._bucket,
            "CopySource": copy_source,
            "Key": final_key,
        }
        if source_etag:
            kwargs["CopySourceIfMatch"] = source_etag

        def _do_copy() -> None:
            try:
                self._client.copy_object(**kwargs)
            except ClientError as e:
                code = e.response.get("Error", {}).get("Code")
                if code in ("412", "PreconditionFailed"):
                    raise LogoVerificationFailedError(
                        "Storage object was modified concurrently during promotion."
                    ) from e
                if code in ("404", "NoSuchKey", "NotFound"):
                    raise LogoObjectNotFoundError from e
                raise LogoVerificationFailedError(f"Storage copy failed: {code}") from e

        await asyncio.to_thread(_do_copy)
