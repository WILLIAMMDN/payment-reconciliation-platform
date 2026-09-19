"""FastAPI routes for external POS configuration and imported sales."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.pos_integrations.application.use_cases import (
    CreatePosIntegration,
    CreatePosLocationMapping,
    GetExternalSale,
    ImportExternalSale,
    ListExternalSales,
    ListPosIntegrations,
    ListPosLocationMappings,
    MatchExternalSalePayment,
)
from recon_api.modules.pos_integrations.presentation.schemas import (
    ExternalSaleImport,
    ExternalSalePaymentMatchCreate,
    ExternalSalePaymentMatchRead,
    ExternalSaleRead,
    PosIntegrationCreate,
    PosIntegrationRead,
    PosLocationMappingCreate,
    PosLocationMappingRead,
)

integration_router = APIRouter(prefix="/pos-integrations", tags=["pos-integrations"])
external_sales_router = APIRouter(prefix="/external-sales", tags=["external-sales"])


@integration_router.post(
    "",
    response_model=PosIntegrationRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_pos_integration(
    payload: PosIntegrationCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.MANAGE_POS_INTEGRATION)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await CreatePosIntegration(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        name=payload.name,
        provider_name=payload.provider_name,
        connection_mode=payload.connection_mode.value,
    )


@integration_router.get(
    "",
    response_model=list[PosIntegrationRead],
    status_code=status.HTTP_200_OK,
)
async def list_pos_integrations(
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_EXTERNAL_SALE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    return await ListPosIntegrations(session).execute(business_id=context.current_business.id)


@integration_router.post(
    "/{integration_id}/mappings",
    response_model=PosLocationMappingRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_pos_location_mapping(
    integration_id: UUID,
    payload: PosLocationMappingCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.MANAGE_POS_INTEGRATION)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await CreatePosLocationMapping(session).execute(
        business_id=context.current_business.id,
        integration_id=integration_id,
        branch_id=payload.branch_id,
        register_id=payload.register_id,
        external_branch_key=payload.external_branch_key,
        external_register_key=payload.external_register_key,
    )


@integration_router.get(
    "/{integration_id}/mappings",
    response_model=list[PosLocationMappingRead],
    status_code=status.HTTP_200_OK,
)
async def list_pos_location_mappings(
    integration_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_EXTERNAL_SALE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[dict[str, object]]:
    return await ListPosLocationMappings(session).execute(
        business_id=context.current_business.id,
        integration_id=integration_id,
    )


@integration_router.post(
    "/{integration_id}/sales",
    response_model=ExternalSaleRead,
    status_code=status.HTTP_201_CREATED,
)
async def import_external_sale(
    integration_id: UUID,
    payload: ExternalSaleImport,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.IMPORT_EXTERNAL_SALE)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await ImportExternalSale(session).execute(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        integration_id=integration_id,
        external_sale_id=payload.external_sale_id,
        receipt_number=payload.receipt_number,
        external_branch_key=payload.external_branch_key,
        external_register_key=payload.external_register_key,
        total_amount=payload.total_amount,
        currency=payload.currency,
        occurred_at=payload.occurred_at,
        items=[item.model_dump() for item in payload.items],
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@external_sales_router.get(
    "",
    response_model=list[ExternalSaleRead],
    status_code=status.HTTP_200_OK,
)
async def list_external_sales(
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_EXTERNAL_SALE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    integration_id: UUID | None = None,
    branch_id: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[dict[str, object]]:
    return await ListExternalSales(session).execute(
        business_id=context.current_business.id,
        integration_id=integration_id,
        branch_id=branch_id,
        limit=limit,
        offset=offset,
    )


@external_sales_router.get(
    "/{sale_id}",
    response_model=ExternalSaleRead,
    status_code=status.HTTP_200_OK,
)
async def get_external_sale(
    sale_id: UUID,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.VIEW_EXTERNAL_SALE)),
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await GetExternalSale(session).execute(
        business_id=context.current_business.id,
        sale_id=sale_id,
    )


@external_sales_router.post(
    "/{sale_id}/match-payment",
    response_model=ExternalSalePaymentMatchRead,
    status_code=status.HTTP_201_CREATED,
)
async def match_external_sale_payment(
    sale_id: UUID,
    payload: ExternalSalePaymentMatchCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.MATCH_EXTERNAL_PAYMENT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await MatchExternalSalePayment(session).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        sale_id=sale_id,
        payment_id=payload.payment_id,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )
