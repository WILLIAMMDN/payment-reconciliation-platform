"""Read-only API for the active business subscription and visible plan catalog."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.subscriptions.application.queries import (
    GetCurrentBusinessSubscription,
    ListVisiblePlans,
)
from recon_api.modules.subscriptions.infrastructure.repositories import (
    SqlAlchemySubscriptionRepository,
)
from recon_api.modules.subscriptions.presentation.schemas import (
    CurrentSubscriptionRead,
    PlanRead,
)

router = APIRouter(prefix="/subscription", tags=["subscription"])


@router.get(
    "/current",
    response_model=CurrentSubscriptionRead,
    status_code=status.HTTP_200_OK,
    summary="Get the current business SaaS subscription",
)
async def get_current_subscription(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_SUBSCRIPTION))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> CurrentSubscriptionRead:
    """Return the subscription selected by the validated X-Business-Id context."""
    repository = SqlAlchemySubscriptionRepository(session)
    subscription = await GetCurrentBusinessSubscription(repository).execute(
        business_id=context.current_business.id
    )
    return CurrentSubscriptionRead.from_domain(
        business_id=context.current_business.id,
        subscription=subscription,
    )


@router.get(
    "/plans",
    response_model=list[PlanRead],
    status_code=status.HTTP_200_OK,
    summary="List visible active plans",
)
async def list_visible_plans(
    _context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_SUBSCRIPTION))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[PlanRead]:
    """Return only real, operator-configured catalog rows; an empty catalog is valid."""
    repository = SqlAlchemySubscriptionRepository(session)
    plans = await ListVisiblePlans(repository).execute()
    return [PlanRead.from_domain(plan) for plan in plans]
