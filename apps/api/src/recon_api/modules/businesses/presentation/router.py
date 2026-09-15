"""Authenticated business bootstrap and active-context API."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database, get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.audit.infrastructure.repositories import SqlAlchemyAuditWriter
from recon_api.modules.businesses.application.create_business import (
    CreateBusiness,
    CreateBusinessCommand,
)
from recon_api.modules.businesses.application.list_businesses import ListUserBusinesses
from recon_api.modules.businesses.application.update_business import UpdateBusiness
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.infrastructure.repositories import (
    SqlAlchemyBusinessAdministrationRepository,
    SqlAlchemyBusinessContextRepository,
)
from recon_api.modules.businesses.presentation.dependencies import (
    get_business_context,
    require_permission,
)
from recon_api.modules.businesses.presentation.schemas import (
    BusinessCreateRequest,
    BusinessCreateResponse,
    BusinessUpdateRequest,
    CurrentBusinessResponse,
    UserBusinessResponse,
)
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.identity_access.domain.entities import CurrentUser
from recon_api.modules.identity_access.presentation.dependencies import get_current_user

router = APIRouter(prefix="/businesses", tags=["businesses"])


@router.post(
    "",
    response_model=BusinessCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a business and OWNER membership",
)
async def create_business(
    payload: BusinessCreateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    """Bootstrap a business without requiring an active X-Business-Id header."""
    return await CreateBusiness(database).execute(
        CreateBusinessCommand(
            actor_user_id=current_user.id,
            idempotency_key=idempotency_key,
            name=payload.name,
            operating_mode=payload.operating_mode,
            workflow_mode=payload.workflow_mode,
            currency=payload.currency,
            timezone=payload.timezone,
            request_id=get_request_id(),
        )
    )


@router.get(
    "",
    response_model=list[UserBusinessResponse],
    status_code=status.HTTP_200_OK,
    summary="List the authenticated user's businesses",
)
async def list_businesses(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[UserBusinessResponse]:
    """List only businesses reached through the authenticated user's memberships."""
    repository = SqlAlchemyBusinessContextRepository(session)
    contexts = await ListUserBusinesses(repository).execute(current_user=current_user)
    return [UserBusinessResponse.from_context(context) for context in contexts]


@router.get("/current", response_model=CurrentBusinessResponse)
async def current_business(
    context: Annotated[BusinessContext, Depends(get_business_context)],
) -> CurrentBusinessResponse:
    """Return active business product context and canonical RBAC capabilities."""
    return CurrentBusinessResponse.from_context(context)


@router.patch("/current", response_model=CurrentBusinessResponse)
async def update_current_business(
    payload: BusinessUpdateRequest,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.MANAGE_BUSINESS))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> CurrentBusinessResponse:
    """Update audited, non-financial Business administration fields."""
    business = await UpdateBusiness(
        SqlAlchemyBusinessAdministrationRepository(session),
        SqlAlchemyAuditWriter(session),
    ).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
        name=payload.name,
        timezone=payload.timezone,
        operating_mode=payload.operating_mode,
        workflow_mode=payload.workflow_mode,
    )
    return CurrentBusinessResponse.from_context(
        BusinessContext(
            current_user=context.current_user,
            current_business=business,
            membership=context.membership,
        )
    )
