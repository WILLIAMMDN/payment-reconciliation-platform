"""FastAPI routes for immutable Sale facts."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import (
    require_permission,
    require_permissions,
)
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.payments.application.queries import PaymentQueries
from recon_api.modules.payments.presentation.schemas import PaymentRead
from recon_api.modules.sales.application.use_cases import CreateSale, GetSale, ListSales
from recon_api.modules.sales.presentation.schemas import SaleCreate, SaleRead

router = APIRouter(prefix="/sales", tags=["sales"])


@router.post("", response_model=SaleRead, status_code=status.HTTP_201_CREATED)
async def create_sale(
    payload: SaleCreate,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.CREATE_SALE))],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Create one immutable Sale in the active business."""
    return await CreateSale(session).execute(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        branch_id=payload.branch_id,
        register_id=payload.register_id,
        shift_id=payload.shift_id,
        sale_number=payload.sale_number,
        total_amount=payload.total_amount,
        currency=payload.currency,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get("", response_model=list[SaleRead], status_code=status.HTTP_200_OK)
async def list_sales(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_SALE))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[SaleRead]:
    """List a bounded newest-first Sale history in the active Business."""
    sales = await ListSales(session).execute(
        business_id=context.current_business.id,
        limit=limit,
        offset=offset,
    )
    return [SaleRead.from_domain(sale) for sale in sales]


@router.get("/{sale_id}", response_model=SaleRead, status_code=status.HTTP_200_OK)
async def get_sale(
    sale_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_SALE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> SaleRead:
    """Get a Sale within the active business boundary."""
    sale = await GetSale(session).execute(
        business_id=context.current_business.id,
        sale_id=sale_id,
    )
    return SaleRead.from_domain(sale)


@router.get(
    "/{sale_id}/payments",
    response_model=list[PaymentRead],
    status_code=status.HTTP_200_OK,
)
async def list_sale_payments(
    sale_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permissions(Permission.VIEW_SALE, Permission.VIEW_PAYMENT)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    """List Payments allocated to one tenant-scoped Sale."""
    await GetSale(session).execute(
        business_id=context.current_business.id,
        sale_id=sale_id,
    )
    return await PaymentQueries(session).list_for_sale(
        business_id=context.current_business.id,
        sale_id=sale_id,
    )
