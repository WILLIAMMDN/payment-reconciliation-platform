"""FastAPI routes for drawer movements and compensating reversals."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.cash_movements.application.use_cases import (
    CreateCashMovement,
    ReverseCashMovement,
)
from recon_api.modules.cash_movements.domain.enums import CashMovementType
from recon_api.modules.cash_movements.presentation.schemas import (
    CashMovementCreate,
    CashMovementRead,
    CashMovementReversalCreate,
)
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key

router = APIRouter(prefix="/cash-movements", tags=["cash-movements"])


@router.post("", response_model=CashMovementRead, status_code=status.HTTP_201_CREATED)
async def create_cash_movement(
    payload: CashMovementCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.CREATE_CASH_MOVEMENT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Create an independent non-reversal drawer movement."""
    return await CreateCashMovement(session).execute(
        business=context.current_business,
        role=context.membership.role,
        actor_user_id=context.current_user.id,
        shift_id=payload.shift_id,
        movement_type=CashMovementType(payload.type),
        amount=payload.amount,
        currency=payload.currency,
        reason=payload.reason,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.post(
    "/{movement_id}/reverse",
    response_model=CashMovementRead,
    status_code=status.HTTP_201_CREATED,
)
async def reverse_cash_movement(
    movement_id: UUID,
    payload: CashMovementReversalCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.REVERSE_CASH_MOVEMENT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Append the unique exact reversal of an eligible movement."""
    return await ReverseCashMovement(session).execute(
        business=context.current_business,
        actor_user_id=context.current_user.id,
        movement_id=movement_id,
        reason=payload.reason,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )
