"""FastAPI routes for human evidence review and secure final-object viewing."""

from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.payments.application.ports import StoragePort
from recon_api.modules.payments.application.reviews import (
    EvidenceReviewQueries,
    ReviewPaymentEvidence,
)
from recon_api.modules.payments.presentation.review_schemas import (
    EvidenceReviewCreate,
    EvidenceReviewRead,
    EvidenceViewIntentResponse,
)
from recon_api.modules.payments.presentation.router import get_storage

router = APIRouter(prefix="/payments", tags=["evidence-review"])


@router.post(
    "/{payment_id}/evidence/{evidence_id}/reviews",
    response_model=EvidenceReviewRead,
    response_model_exclude_unset=True,
    status_code=status.HTTP_201_CREATED,
)
async def review_evidence(
    payment_id: UUID,
    evidence_id: UUID,
    payload: EvidenceReviewCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.REVIEW_PAYMENT_EVIDENCE)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Append a human review without changing the original OCR extraction."""
    corrections = cast(
        dict[str, str | None],
        payload.corrections.model_dump(mode="json", exclude_unset=True),
    )
    return await ReviewPaymentEvidence(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        payment_id=payment_id,
        evidence_id=evidence_id,
        corrections=corrections,
        reason=payload.reason,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get(
    "/{payment_id}/evidence/{evidence_id}/reviews",
    response_model=list[EvidenceReviewRead],
    response_model_exclude_unset=True,
)
async def list_evidence_reviews(
    payment_id: UUID,
    evidence_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.REVIEW_PAYMENT_EVIDENCE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    """Return append-only review history in ascending revision order."""
    return await EvidenceReviewQueries(session).list_reviews(
        business_id=context.current_business.id,
        payment_id=payment_id,
        evidence_id=evidence_id,
    )


@router.post(
    "/{payment_id}/evidence/{evidence_id}/view-intent",
    response_model=EvidenceViewIntentResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_evidence_view_intent(
    payment_id: UUID,
    evidence_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.REVIEW_PAYMENT_EVIDENCE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    storage: Annotated[StoragePort, Depends(get_storage)],
) -> dict[str, str]:
    """Issue a five-minute GET-only URL for the persisted final object."""
    return await EvidenceReviewQueries(session).create_view_intent(
        business_id=context.current_business.id,
        payment_id=payment_id,
        evidence_id=evidence_id,
        storage=storage,
    )
