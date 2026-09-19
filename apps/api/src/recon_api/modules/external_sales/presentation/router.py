"""FastAPI routes for external POS integration."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.external_sales.application.use_cases import ExternalPosService
from recon_api.modules.external_sales.presentation.schemas import (
    ExternalLocationMappingCreate,
    ExternalLocationMappingRead,
    ExternalSaleImport,
    ExternalSalePaymentCreate,
    ExternalSaleRead,
    ExternalSystemCreate,
    ExternalSystemRead,
)
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.payments.presentation.schemas import PaymentRead

router = APIRouter(prefix="/external-pos", tags=["external-pos"])


@router.post("/systems", response_model=ExternalSystemRead, status_code=status.HTTP_201_CREATED)
async def create_external_system(
    payload: ExternalSystemCreate,
    context: Annotated[
        BusinessContext, Depends(require_permission(Permission.MANAGE_BUSINESS_SETTINGS))
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> ExternalSystemRead:
    record = await ExternalPosService(session).create_system(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        name=payload.name,
        system_type=payload.system_type,
    )
    return ExternalSystemRead.model_validate(record)


@router.get("/systems", response_model=list[ExternalSystemRead])
async def list_external_systems(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[ExternalSystemRead]:
    records = await ExternalPosService(session).list_systems(
        business_id=context.current_business.id
    )
    return [ExternalSystemRead.model_validate(record) for record in records]


@router.post(
    "/systems/{external_system_id}/mappings",
    response_model=ExternalLocationMappingRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_external_mapping(
    external_system_id: UUID,
    payload: ExternalLocationMappingCreate,
    context: Annotated[
        BusinessContext, Depends(require_permission(Permission.MANAGE_BUSINESS_SETTINGS))
    ],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> ExternalLocationMappingRead:
    record = await ExternalPosService(session).create_mapping(
        business_id=context.current_business.id,
        external_system_id=external_system_id,
        external_branch_ref=payload.external_branch_ref,
        external_register_ref=payload.external_register_ref,
        branch_id=payload.branch_id,
        register_id=payload.register_id,
    )
    return ExternalLocationMappingRead.model_validate(record)


@router.get(
    "/systems/{external_system_id}/mappings",
    response_model=list[ExternalLocationMappingRead],
)
async def list_external_mappings(
    external_system_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> list[ExternalLocationMappingRead]:
    records = await ExternalPosService(session).list_mappings(
        business_id=context.current_business.id,
        external_system_id=external_system_id,
    )
    return [ExternalLocationMappingRead.model_validate(record) for record in records]


@router.post(
    "/systems/{external_system_id}/sales",
    response_model=ExternalSaleRead,
    status_code=status.HTTP_201_CREATED,
)
async def import_external_sale(
    external_system_id: UUID,
    payload: ExternalSaleImport,
    context: Annotated[
        BusinessContext, Depends(require_permission(Permission.MANAGE_BUSINESS_SETTINGS))
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await ExternalPosService(session).import_sale(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        external_system_id=external_system_id,
        external_sale_id=payload.external_sale_id,
        sale_number=payload.sale_number,
        external_branch_ref=payload.external_branch_ref,
        external_register_ref=payload.external_register_ref,
        total_amount=payload.total_amount,
        currency=payload.currency,
        occurred_at=payload.occurred_at,
        items=[item.model_dump() for item in payload.items],
        raw_payload=payload.raw_payload,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )


@router.get("/sales", response_model=list[ExternalSaleRead])
async def list_external_sales(
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[dict[str, object]]:
    return await ExternalPosService(session).list_sales(
        business_id=context.current_business.id,
        limit=limit,
        offset=offset,
    )


@router.get("/sales/{sale_id}", response_model=ExternalSaleRead)
async def get_external_sale(
    sale_id: UUID,
    context: Annotated[BusinessContext, Depends(require_permission(Permission.VIEW_PAYMENT))],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await ExternalPosService(session).get_sale(
        business_id=context.current_business.id,
        sale_id=sale_id,
    )


@router.post(
    "/sales/{sale_id}/payments",
    response_model=PaymentRead,
    status_code=status.HTTP_201_CREATED,
)
async def record_external_sale_payment(
    sale_id: UUID,
    payload: ExternalSalePaymentCreate,
    context: Annotated[
        BusinessContext, Depends(require_permission(Permission.CREATE_DIGITAL_PAYMENT))
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    return await ExternalPosService(session).record_external_payment(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        sale_id=sale_id,
        client_capture_id=payload.client_capture_id,
        method=payload.method,
        amount=payload.amount,
        currency=payload.currency,
        occurred_at=payload.occurred_at,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )
