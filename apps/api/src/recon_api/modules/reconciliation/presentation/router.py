"""FastAPI routes for Shift reconciliation and latest anomaly reads."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.reconciliation.application.use_cases import (
    ReconciliationQueries,
    ResolveReconciliationAnomaly,
    RunShiftReconciliation,
)
from recon_api.modules.reconciliation.presentation.schemas import (
    AnomalyResolutionCreate,
    AnomalyResolutionResponse,
    ReconciliationRunRead,
    ShiftAnomaliesRead,
)

router = APIRouter(prefix="/shifts", tags=["reconciliation"])


@router.post(
    "/{shift_id}/reconciliation",
    response_model=ReconciliationRunRead,
    status_code=status.HTTP_201_CREATED,
    summary="Run Shift Reconciliation",
)
async def run_shift_reconciliation(
    shift_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SHIFT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Create one atomic snapshot without changing source financial facts."""
    return await RunShiftReconciliation(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        shift_id=shift_id,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get(
    "/{shift_id}/reconciliation/latest",
    response_model=ReconciliationRunRead,
    status_code=status.HTTP_200_OK,
    summary="Get Latest Shift Reconciliation",
)
async def get_latest_shift_reconciliation(
    shift_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SHIFT)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Return summary metadata for the latest completed run."""
    return await ReconciliationQueries(session).latest(
        business_id=context.current_business.id,
        shift_id=shift_id,
    )


@router.get(
    "/{shift_id}/anomalies",
    response_model=ShiftAnomaliesRead,
    status_code=status.HTTP_200_OK,
    summary="Get Current Shift Anomalies",
)
async def get_current_shift_anomalies(
    shift_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SHIFT)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Return anomalies from the latest completed run, never a live recalculation."""
    return await ReconciliationQueries(session).current_anomalies(
        business_id=context.current_business.id,
        shift_id=shift_id,
    )


@router.post(
    "/{shift_id}/anomalies/{anomaly_id}/resolve",
    response_model=AnomalyResolutionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Resolve Reconciliation Anomaly",
)
async def resolve_reconciliation_anomaly(
    shift_id: UUID,
    anomaly_id: UUID,
    payload: AnomalyResolutionCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.RESOLVE_RECONCILIATION_ANOMALY)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Atomically record human resolution of a detected shift anomaly."""
    return await ResolveReconciliationAnomaly(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        shift_id=shift_id,
        anomaly_id=anomaly_id,
        reason=payload.reason,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )
