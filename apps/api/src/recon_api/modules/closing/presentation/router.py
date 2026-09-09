"""FastAPI routes for cash position and immutable Shift close."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import (
    require_permission,
    require_permissions,
)
from recon_api.modules.closing.application.use_cases import (
    CloseShift,
    GetCashClose,
    GetCashPosition,
)
from recon_api.modules.closing.presentation.schemas import (
    CashCloseRead,
    CashCloseRequest,
    CashPositionRead,
)
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key

router = APIRouter(prefix="/shifts", tags=["shifts"])


@router.get(
    "/{shift_id}/cash-position",
    response_model=CashPositionRead,
    status_code=status.HTTP_200_OK,
)
async def get_cash_position(
    shift_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SHIFT)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> CashPositionRead:
    """Derive the current cash position from committed Shift facts."""
    position = await GetCashPosition(session).execute(
        business=context.current_business,
        shift_id=shift_id,
    )
    return CashPositionRead.from_domain(position)


@router.post(
    "/{shift_id}/close",
    response_model=CashCloseRead,
    status_code=status.HTTP_201_CREATED,
)
async def close_shift(
    shift_id: UUID,
    payload: CashCloseRequest,
    context: Annotated[
        BusinessContext,
        Depends(
            require_permissions(
                Permission.DECLARE_OBSERVED_CASH,
                Permission.CLOSE_SHIFT,
            )
        ),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Close one Shift and freeze its reconciliation snapshot atomically."""
    return await CloseShift(session).execute(
        business=context.current_business,
        role=context.membership.role,
        actor_user_id=context.current_user.id,
        shift_id=shift_id,
        observed_cash=payload.observed_cash,
        currency=payload.currency,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get(
    "/{shift_id}/cash-close",
    response_model=CashCloseRead,
    status_code=status.HTTP_200_OK,
)
async def get_cash_close(
    shift_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SHIFT)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> CashCloseRead:
    """Return the official close snapshot without recalculating it."""
    close = await GetCashClose(session).execute(
        business_id=context.current_business.id,
        shift_id=shift_id,
    )
    return CashCloseRead.from_domain(close)
