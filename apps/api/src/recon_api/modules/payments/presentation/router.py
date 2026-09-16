"""FastAPI route for atomic Payment recording and evidence ingestion."""

from datetime import datetime
from functools import lru_cache
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.config.settings import Settings, get_settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.errors import PermissionDeniedError
from recon_api.modules.businesses.domain.permissions import Permission, has_permission
from recon_api.modules.businesses.presentation.dependencies import (
    get_business_context,
    require_permission,
)
from recon_api.modules.extraction.application.queries import EvidenceQueries
from recon_api.modules.extraction.presentation.schemas import EvidenceExtractionRead
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.payments.application.ports import StoragePort
from recon_api.modules.payments.application.queries import PaymentQueries
from recon_api.modules.payments.application.summaries import DigitalPaymentSummaryQueries
from recon_api.modules.payments.application.use_cases import (
    CreateEvidenceUploadIntent,
    FinalizePaymentEvidence,
    RecordPayment,
    RecordQuickCapturePayment,
)
from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentSource
from recon_api.modules.payments.domain.errors import InvalidDigitalSummaryPeriodError
from recon_api.modules.payments.infrastructure.storage import S3CompatibleStorageAdapter
from recon_api.modules.payments.presentation.schemas import (
    DigitalPaymentSummaryRead,
    EvidenceFinalizeRequest,
    EvidenceUploadIntentRequest,
    EvidenceUploadIntentResponse,
    PaymentCreate,
    PaymentDuplicateCandidateRead,
    PaymentEvidenceRead,
    PaymentRead,
    QuickCapturePaymentCreate,
)

router = APIRouter(prefix="/payments", tags=["payments"])


@lru_cache
def _get_storage_cached(
    endpoint_url: str,
    region: str,
    bucket: str,
    access_key: str,
    secret_key: str,
    auto_provision: bool,
    cors_allowed_origins: tuple[str, ...],
) -> S3CompatibleStorageAdapter:
    adapter = S3CompatibleStorageAdapter(
        endpoint_url=endpoint_url,
        region=region,
        bucket=bucket,
        access_key=access_key,
        secret_key=secret_key,
    )
    if auto_provision:
        adapter.provision_storage(allowed_origins=cors_allowed_origins)
    return adapter


def get_storage(
    settings: Annotated[Settings, Depends(get_settings)],
) -> StoragePort:
    return _get_storage_cached(
        settings.s3_endpoint_url,
        settings.s3_region,
        settings.s3_bucket,
        settings.s3_access_key,
        settings.s3_secret_key,
        settings.s3_auto_provision,
        settings.cors_allowed_origins,
    )


def authorize_payment_method(
    payload: PaymentCreate,
    context: Annotated[BusinessContext, Depends(get_business_context)],
) -> BusinessContext:
    """Reusable presentation authorization dependency enforcing tender-specific permissions."""
    required_permission = (
        Permission.CREATE_CASH_PAYMENT
        if payload.method == PaymentMethod.CASH
        else Permission.CREATE_DIGITAL_PAYMENT
    )
    if not has_permission(
        context.membership.role,
        required_permission,
        context.current_business.workflow_mode,
    ):
        raise PermissionDeniedError(
            action=required_permission.value,
            role=context.membership.role.value,
        )
    return context


@router.post("", response_model=PaymentRead, status_code=status.HTTP_201_CREATED)
async def record_payment(
    payload: PaymentCreate,
    context: Annotated[BusinessContext, Depends(authorize_payment_method)],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Record a cash or digital Payment and exactly one full allocation in one transaction."""
    return await RecordPayment(session).execute(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        sale_id=payload.sale_id,
        method=PaymentMethod(payload.method),
        amount=payload.amount,
        currency=payload.currency,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.post(
    "/quick-capture",
    response_model=PaymentRead,
    status_code=status.HTTP_201_CREATED,
)
async def record_quick_capture(
    payload: QuickCapturePaymentCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.CREATE_DIGITAL_PAYMENT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Record a standalone digital declaration without a Sale or cash Shift."""
    return await RecordQuickCapturePayment(session).execute(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        client_capture_id=payload.client_capture_id,
        method=payload.method,
        amount=payload.amount,
        currency=payload.currency,
        occurred_at=payload.occurred_at,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get("/digital-summary", response_model=DigitalPaymentSummaryRead)
async def get_digital_summary(
    period_start: Annotated[datetime, Query()],
    period_end: Annotated[datetime, Query()],
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Return provider/day totals and evidence exceptions for one bounded period."""
    if period_start.tzinfo is None or period_end.tzinfo is None:
        raise InvalidDigitalSummaryPeriodError(
            "period_start and period_end must include timezone offsets."
        )
    return await DigitalPaymentSummaryQueries(session).summarize(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        business_timezone=context.current_business.timezone,
        period_start=period_start,
        period_end=period_end,
    )


@router.get("", response_model=list[PaymentRead])
async def list_payments(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    source: Annotated[PaymentSource | None, Query()] = None,
    method: Annotated[PaymentMethod | None, Query()] = None,
) -> list[dict[str, object]]:
    """List a bounded newest-first Payment history in the active Business."""
    return await PaymentQueries(session).list_payments(
        business_id=context.current_business.id,
        limit=limit,
        offset=offset,
        source=source,
        method=method,
    )


@router.get("/{payment_id}", response_model=PaymentRead)
async def get_payment(
    payment_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Read one Payment, including its current duplicate status, tenant-safely."""
    return await PaymentQueries(session).get_payment(
        business_id=context.current_business.id,
        payment_id=payment_id,
    )


@router.get(
    "/{payment_id}/duplicate-candidates",
    response_model=list[PaymentDuplicateCandidateRead],
)
async def list_duplicate_candidates(
    payment_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    """List durable duplicate explanations inside the active Business boundary."""
    return await PaymentQueries(session).list_duplicate_candidates(
        business_id=context.current_business.id,
        payment_id=payment_id,
    )


@router.post(
    "/{payment_id}/evidence/upload-intent",
    response_model=EvidenceUploadIntentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_upload_intent(
    payment_id: UUID,
    payload: EvidenceUploadIntentRequest,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.CREATE_PAYMENT_EVIDENCE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    storage: Annotated[StoragePort, Depends(get_storage)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict[str, object]:
    """Request a presigned POST policy to upload evidence directly to S3/MinIO."""
    return await CreateEvidenceUploadIntent(session).execute(
        business_id=context.current_business.id,
        payment_id=payment_id,
        mime_type=payload.mime_type,
        size_bytes=payload.size_bytes,
        capture_source=payload.capture_source,
        storage=storage,
        ttl_seconds=settings.s3_presign_ttl_seconds,
    )


@router.post(
    "/{payment_id}/evidence",
    response_model=PaymentEvidenceRead,
    status_code=status.HTTP_201_CREATED,
)
async def finalize_evidence(
    payment_id: UUID,
    payload: EvidenceFinalizeRequest,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.CREATE_PAYMENT_EVIDENCE)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    storage: Annotated[StoragePort, Depends(get_storage)],
) -> dict[str, object]:
    """Finalize evidence after direct storage upload; verifies object and SHA-256."""
    return await FinalizePaymentEvidence(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        payment_id=payment_id,
        storage_key=payload.storage_key,
        sha256=payload.sha256,
        mime_type=payload.mime_type,
        size_bytes=payload.size_bytes,
        evidence_type=payload.evidence_type,
        capture_source=payload.capture_source,
        captured_at=payload.captured_at,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
        storage=storage,
    )


@router.get(
    "/{payment_id}/evidence",
    response_model=list[PaymentEvidenceRead],
)
async def list_evidence(
    payment_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    """List PaymentEvidence records inside the active Business boundary."""
    return await EvidenceQueries(session).list_for_payment(
        business_id=context.current_business.id,
        payment_id=payment_id,
    )


@router.get(
    "/{payment_id}/evidence/{evidence_id}/extraction",
    response_model=EvidenceExtractionRead,
)
async def get_evidence_extraction(
    payment_id: UUID,
    evidence_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Return one normalized OCR result without raw text or storage credentials."""
    return await EvidenceQueries(session).get_extraction(
        business_id=context.current_business.id,
        payment_id=payment_id,
        evidence_id=evidence_id,
    )
