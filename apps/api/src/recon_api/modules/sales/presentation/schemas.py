"""Strict HTTP schemas for Sale endpoints."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.sales.domain.entities import Sale
from recon_api.modules.sales.domain.enums import SaleStatus


class SaleCreate(BaseModel):
    """Payload for recording one immutable commercial obligation."""

    model_config = ConfigDict(extra="forbid")

    branch_id: UUID
    register_id: UUID
    shift_id: UUID
    sale_number: str = Field(min_length=1)
    total_amount: ExactNonNegativeMoney
    currency: CurrencyCode

    @field_validator("sale_number")
    @classmethod
    def sale_number_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Sale number cannot be blank.")
        return value


class SaleRead(BaseModel):
    """Public immutable Sale representation."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    branch_id: UUID
    register_id: UUID
    shift_id: UUID
    created_by_user_id: UUID
    sale_number: str
    total_amount: ExactNonNegativeMoney
    currency: CurrencyCode
    status: SaleStatus
    occurred_at: datetime
    created_at: datetime

    @classmethod
    def from_domain(cls, sale: Sale) -> "SaleRead":
        return cls(
            id=sale.id,
            business_id=sale.business_id,
            branch_id=sale.branch_id,
            register_id=sale.register_id,
            shift_id=sale.shift_id,
            created_by_user_id=sale.created_by_user_id,
            sale_number=sale.sale_number,
            total_amount=sale.total_amount,
            currency=sale.currency,
            status=sale.status,
            occurred_at=sale.occurred_at,
            created_at=sale.created_at,
        )
