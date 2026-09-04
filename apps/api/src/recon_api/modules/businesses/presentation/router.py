"""Minimal protected business API."""

from typing import Annotated

from fastapi import APIRouter, Depends

from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.presentation.dependencies import get_current_business
from recon_api.modules.businesses.presentation.schemas import CurrentBusinessResponse

router = APIRouter(prefix="/businesses", tags=["businesses"])


@router.get("/current", response_model=CurrentBusinessResponse)
async def current_business(
    business: Annotated[Business, Depends(get_current_business)],
) -> CurrentBusinessResponse:
    """Return the business already authorized for the current user and request."""
    return CurrentBusinessResponse(
        id=business.id,
        name=business.name,
        currency=business.currency,
        timezone=business.timezone,
        created_at=business.created_at,
        updated_at=business.updated_at,
    )
