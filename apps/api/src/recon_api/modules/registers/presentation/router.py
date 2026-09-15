"""FastAPI router for register management."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.audit.infrastructure.repositories import SqlAlchemyAuditWriter
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.registers.application.use_cases import (
    ChangeRegisterStatus,
    CreateRegister,
    GetRegister,
    ListRegisters,
    UpdateRegister,
)
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.infrastructure.repositories import SqlAlchemyRegisterRepository
from recon_api.modules.registers.presentation.schemas import (
    RegisterCreate,
    RegisterRead,
    RegisterUpdate,
)

router = APIRouter(prefix="/registers", tags=["registers"])


@router.post(
    "",
    response_model=RegisterRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new register",
)
async def create_register(
    payload: RegisterCreate,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.CREATE_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> RegisterRead:
    """Create a new register associated with a branch in the active business."""
    repository = SqlAlchemyRegisterRepository(session)
    register = await CreateRegister(repository, SqlAlchemyAuditWriter(session)).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        branch_id=payload.branch_id,
        name=payload.name,
        code=payload.code,
    )
    return RegisterRead.from_domain(register)


@router.patch("/{register_id}", response_model=RegisterRead)
async def update_register(
    register_id: UUID,
    payload: RegisterUpdate,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.MANAGE_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> RegisterRead:
    """Update audited Register labels without moving historical ownership."""
    register = await UpdateRegister(
        SqlAlchemyRegisterRepository(session), SqlAlchemyAuditWriter(session)
    ).execute(
        business_id=context.current_business.id,
        register_id=register_id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        name=payload.name,
        code=payload.code,
    )
    return RegisterRead.from_domain(register)


@router.post("/{register_id}/activate", response_model=RegisterRead)
async def activate_register(
    register_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.MANAGE_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> RegisterRead:
    """Activate a Register whose Branch is active."""
    register = await ChangeRegisterStatus(
        SqlAlchemyRegisterRepository(session), SqlAlchemyAuditWriter(session)
    ).execute(
        business_id=context.current_business.id,
        register_id=register_id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        target_status=RegisterStatus.ACTIVE,
    )
    return RegisterRead.from_domain(register)


@router.post("/{register_id}/deactivate", response_model=RegisterRead)
async def deactivate_register(
    register_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.MANAGE_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> RegisterRead:
    """Deactivate a Register only when it has no open Shift."""
    register = await ChangeRegisterStatus(
        SqlAlchemyRegisterRepository(session), SqlAlchemyAuditWriter(session)
    ).execute(
        business_id=context.current_business.id,
        register_id=register_id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        target_status=RegisterStatus.INACTIVE,
    )
    return RegisterRead.from_domain(register)


@router.get(
    "",
    response_model=list[RegisterRead],
    status_code=status.HTTP_200_OK,
    summary="List registers",
)
async def list_registers(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    branch_id: Annotated[UUID | None, Query(description="Filter by branch ID")] = None,
) -> list[RegisterRead]:
    """List registers belonging to the active business, optionally filtered by branch."""
    repository = SqlAlchemyRegisterRepository(session)
    registers = await ListRegisters(repository).execute(
        business_id=context.current_business.id,
        branch_id=branch_id,
    )
    return [RegisterRead.from_domain(r) for r in registers]


@router.get(
    "/{register_id}",
    response_model=RegisterRead,
    status_code=status.HTTP_200_OK,
    summary="Get register by ID",
)
async def get_register(
    register_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_REGISTER))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> RegisterRead:
    """Retrieve a register by ID within the active business context."""
    repository = SqlAlchemyRegisterRepository(session)
    register = await GetRegister(repository).execute(
        business_id=context.current_business.id,
        register_id=register_id,
    )
    return RegisterRead.from_domain(register)
