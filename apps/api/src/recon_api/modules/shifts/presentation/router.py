"""FastAPI router for shift operations."""

from http import HTTPStatus
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.errors.exceptions import ApplicationError
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.shifts.application.use_cases import (
    GetCurrentShift,
    GetShift,
    OpenShift,
)
from recon_api.modules.shifts.infrastructure.repositories import SqlAlchemyShiftRepository
from recon_api.modules.shifts.presentation.schemas import OpenShiftRequest, ShiftRead

router = APIRouter(prefix="/shifts", tags=["shifts"])


@router.post(
    "/open",
    response_model=ShiftRead,
    status_code=status.HTTP_201_CREATED,
    summary="Open a new shift",
)
async def open_shift(
    payload: OpenShiftRequest,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.OPEN_SHIFT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> ShiftRead:
    """Open a new shift on a register belonging to the active business."""
    repository = SqlAlchemyShiftRepository(session)
    shift = await OpenShift(repository).execute(
        business_id=context.current_business.id,
        register_id=payload.register_id,
        opened_by_user_id=context.current_user.id,
        opening_cash=payload.opening_cash,
        currency=context.current_business.currency,
    )
    return ShiftRead.from_domain(shift)


@router.get(
    "/current",
    response_model=ShiftRead,
    status_code=status.HTTP_200_OK,
    summary="Get currently open shift for a register",
)
async def get_current_shift(
    register_id: Annotated[UUID, Query(description="The register ID")],
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_SHIFT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> ShiftRead:
    """Retrieve the currently open shift for a given register in the active business."""
    repository = SqlAlchemyShiftRepository(session)
    shift = await GetCurrentShift(repository).execute(
        business_id=context.current_business.id,
        register_id=register_id,
    )
    if shift is None:
        raise ApplicationError(
            code="active_shift_not_found",
            message=f"No active shift found for register '{register_id}'.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=f"No active shift found for register '{register_id}'.",
        )
    return ShiftRead.from_domain(shift)


@router.get(
    "/{shift_id}",
    response_model=ShiftRead,
    status_code=status.HTTP_200_OK,
    summary="Get shift by ID",
)
async def get_shift(
    shift_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_SHIFT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> ShiftRead:
    """Retrieve a shift by ID within the active business context."""
    repository = SqlAlchemyShiftRepository(session)
    shift = await GetShift(repository).execute(
        business_id=context.current_business.id,
        shift_id=shift_id,
    )
    return ShiftRead.from_domain(shift)
