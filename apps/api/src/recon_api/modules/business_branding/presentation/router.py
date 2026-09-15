"""FastAPI routes for reading and managing the active business's branding."""

from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.config.settings import Settings, get_settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database, get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.business_branding.application.logo_upload import (
    CreateLogoUploadIntent,
    FinalizeBusinessLogo,
)
from recon_api.modules.business_branding.application.ports import BrandingStoragePort
from recon_api.modules.business_branding.application.queries import GetBusinessBranding
from recon_api.modules.business_branding.application.update_branding import (
    UpdateBusinessBranding,
    UpdateBusinessBrandingCommand,
)
from recon_api.modules.business_branding.infrastructure.storage import (
    S3CompatibleBrandingStorageAdapter,
)
from recon_api.modules.business_branding.presentation.schemas import (
    BusinessBrandingRead,
    BusinessBrandingUpdateRequest,
    LogoFinalizeRequest,
    LogoUploadIntentRequest,
    LogoUploadIntentResponse,
)
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import (
    get_business_context,
    require_permission,
)

router = APIRouter(prefix="/business-branding", tags=["business-branding"])

ManageBrandingContext = Annotated[
    BusinessContext,
    Depends(require_permission(Permission.MANAGE_BUSINESS_SETTINGS)),
]


@lru_cache
def _get_storage_cached(
    endpoint_url: str,
    region: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    auto_provision: bool,
    cors_allowed_origins: tuple[str, ...],
) -> S3CompatibleBrandingStorageAdapter:
    adapter = S3CompatibleBrandingStorageAdapter(
        endpoint_url=endpoint_url,
        region=region,
        bucket=bucket,
        access_key=access_key,
        secret_key=secret_key,
    )
    if auto_provision:
        adapter.provision_storage(allowed_origins=cors_allowed_origins)
    return adapter


def get_branding_storage(
    settings: Annotated[Settings, Depends(get_settings)],
) -> BrandingStoragePort:
    return _get_storage_cached(
        settings.s3_endpoint_url,
        settings.s3_region,
        settings.s3_branding_bucket,
        settings.s3_access_key,
        settings.s3_secret_key,
        settings.s3_auto_provision,
        settings.cors_allowed_origins,
    )


@router.get("", response_model=BusinessBrandingRead)
async def get_business_branding(
    context: Annotated[BusinessContext, Depends(get_business_context)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    storage: Annotated[BrandingStoragePort, Depends(get_branding_storage)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    """Read the active business's branding. Any active member may view it.

    Branding is non-sensitive display data consumed across future receipt,
    report, and preview surfaces regardless of the viewer's role.
    """
    return await GetBusinessBranding(session).execute(
        business_id=context.current_business.id,
        storage=storage,
        read_ttl_seconds=settings.s3_presign_ttl_seconds,
    )


@router.patch("", response_model=BusinessBrandingRead)
async def update_business_branding(
    payload: BusinessBrandingUpdateRequest,
    context: ManageBrandingContext,
    database: Annotated[Database, Depends(get_database)],
    storage: Annotated[BrandingStoragePort, Depends(get_branding_storage)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    """Update display name, colors, and/or footer text. Never touches the logo."""
    fields_set = payload.model_fields_set
    command = UpdateBusinessBrandingCommand(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        display_name=payload.display_name,
        display_name_provided="display_name" in fields_set,
        primary_color=payload.primary_color,
        primary_color_provided="primary_color" in fields_set,
        secondary_color=payload.secondary_color,
        secondary_color_provided="secondary_color" in fields_set,
        receipt_footer_text=payload.receipt_footer_text,
        receipt_footer_text_provided="receipt_footer_text" in fields_set,
    )
    return await UpdateBusinessBranding(database).execute(
        command,
        storage=storage,
        read_ttl_seconds=settings.s3_presign_ttl_seconds,
    )


@router.post(
    "/logo/upload-intent",
    response_model=LogoUploadIntentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_logo_upload_intent(
    payload: LogoUploadIntentRequest,
    context: ManageBrandingContext,
    storage: Annotated[BrandingStoragePort, Depends(get_branding_storage)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    """Request a presigned PUT URL to upload a logo directly to object storage."""
    return CreateLogoUploadIntent().execute(
        business_id=context.current_business.id,
        mime_type=payload.mime_type,
        size_bytes=payload.size_bytes,
        storage=storage,
        ttl_seconds=settings.s3_presign_ttl_seconds,
    )


@router.post("/logo", response_model=BusinessBrandingRead, status_code=status.HTTP_200_OK)
async def finalize_business_logo(
    payload: LogoFinalizeRequest,
    context: ManageBrandingContext,
    database: Annotated[Database, Depends(get_database)],
    storage: Annotated[BrandingStoragePort, Depends(get_branding_storage)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    """Verify the uploaded object (real bytes, not just declared MIME) and persist it."""
    return await FinalizeBusinessLogo(database).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        storage_key=payload.storage_key,
        sha256=payload.sha256,
        mime_type=payload.mime_type,
        size_bytes=payload.size_bytes,
        request_id=get_request_id(),
        storage=storage,
        read_ttl_seconds=settings.s3_presign_ttl_seconds,
    )
