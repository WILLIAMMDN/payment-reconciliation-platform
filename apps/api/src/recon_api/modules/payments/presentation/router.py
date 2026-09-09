"""FastAPI route for atomic cash Payment recording."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.financial_controls.presentation.dependencies import require_idempotency_key
from recon_api.modules.payments.application.use_cases import RecordCashPayment
from recon_api.modules.payments.domain.enums import PaymentMethod
from recon_api.modules.payments.presentation.schemas import CashPaymentCreate, CashPaymentRead

router = APIRouter(prefix="/payments", tags=["payments"])


@router.post("", response_model=CashPaymentRead, status_code=status.HTTP_201_CREATED)
async def record_cash_payment(
    payload: CashPaymentCreate,
    context: Annotated[
        BusinessContext,
        Depends(require_permission(Permission.CREATE_CASH_PAYMENT)),
    ],
    idempotency_key: Annotated[str, Depends(require_idempotency_key)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> dict[str, object]:
    """Record a cash Payment and exactly one full allocation in one transaction."""
    return await RecordCashPayment(session).execute(
        business_id=context.current_business.id,
        business_currency=context.current_business.currency,
        actor_user_id=context.current_user.id,
        sale_id=payload.sale_id,
        method=PaymentMethod(payload.method),
        amount=payload.amount,
        currency=payload.currency,
        idempotency_key=idempotency_key,
        request_id=get_request_id(),
    )
