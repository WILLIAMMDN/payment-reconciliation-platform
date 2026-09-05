"""FastAPI router for branch management."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.application.use_cases import CreateBranch, GetBranch, ListBranches
from recon_api.modules.branches.infrastructure.repositories import SqlAlchemyBranchRepository
from recon_api.modules.branches.presentation.schemas import BranchCreate, BranchRead
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission

router = APIRouter(prefix="/branches", tags=["branches"])


@router.post(
    "",
    response_model=BranchRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new branch",
)
async def create_branch(
    payload: BranchCreate,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.CREATE_BRANCH))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> BranchRead:
    """Create a new branch scoped to the active business context."""
    repository = SqlAlchemyBranchRepository(session)
    branch = await CreateBranch(repository).execute(
        business_id=context.current_business.id,
        name=payload.name,
        address_text=payload.address_text,
    )
    return BranchRead.from_domain(branch)


@router.get(
    "",
    response_model=list[BranchRead],
    status_code=status.HTTP_200_OK,
    summary="List branches",
)
async def list_branches(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_BRANCH))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[BranchRead]:
    """List all branches visible to the active business."""
    repository = SqlAlchemyBranchRepository(session)
    branches = await ListBranches(repository).execute(
        business_id=context.current_business.id,
    )
    return [BranchRead.from_domain(b) for b in branches]


@router.get(
    "/{branch_id}",
    response_model=BranchRead,
    status_code=status.HTTP_200_OK,
    summary="Get branch by ID",
)
async def get_branch(
    branch_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_BRANCH))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> BranchRead:
    """Retrieve a branch by ID within the active business context."""
    repository = SqlAlchemyBranchRepository(session)
    branch = await GetBranch(repository).execute(
        business_id=context.current_business.id,
        branch_id=branch_id,
    )
    return BranchRead.from_domain(branch)
