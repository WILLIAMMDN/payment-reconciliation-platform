"""HTTP schemas for external POS connections and imported sales."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.payments.domain.enums import PaymentMethod

QuantityText = Annotated[
    str,
    StringConstraints(pattern=r"^[0-9]+(?:\.[0-9]{1,3})?$", min_length=1, max_length=32),
]


class ExternalSystemCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    system_type: str = Field(default="GENERIC_POS", min_length=1, max_length=64)


class ExternalSystemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    business_id: UUID
    name: str
    system_type: str
    status: Literal["ACTIVE", "INACTIVE"]
    created_at: datetime
    updated_at: datetime


class ExternalLocationMappingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_branch_ref: str = Field(min_length=1, max_length=200)
    external_register_ref: str = Field(min_length=1, max_length=200)
    branch_id: UUID
    register_id: UUID | None = None


class ExternalLocationMappingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    business_id: UUID
    external_system_id: UUID
    external_branch_ref: str
    external_register_ref: str
    branch_id: UUID
    register_id: UUID | None
    created_at: datetime


class ExternalSaleItemImport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_number: int = Field(gt=0)
    external_product_id: str | None = Field(default=None, max_length=200)
    sku: str | None = Field(default=None, max_length=200)
    description: str = Field(min_length=1, max_length=1000)
    quantity: QuantityText
    unit_price: ExactNonNegativeMoney | None = None
    subtotal: ExactNonNegativeMoney


class ExternalSaleImport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_sale_id: str = Field(min_length=1, max_length=200)
    sale_number: str | None = Field(default=None, max_length=200)
    external_branch_ref: str = Field(min_length=1, max_length=200)
    external_register_ref: str = Field(min_length=1, max_length=200)
    total_amount: ExactNonNegativeMoney = Field(gt=0)
    currency: CurrencyCode
    occurred_at: AwareDatetime
    items: list[ExternalSaleItemImport] = Field(default_factory=list, max_length=500)
    raw_payload: dict[str, object] = Field(default_factory=dict)


class ExternalSaleItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    line_number: int
    external_product_id: str | None
    sku: str | None
    description: str
    quantity: str
    unit_price: str | None
    subtotal: str
    currency: str


class ExternalSaleRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    external_system_id: UUID
    external_sale_id: str
    sale_number: str | None
    branch_id: UUID
    register_id: UUID | None
    external_branch_ref: str
    external_register_ref: str
    total_amount: str
    currency: str
    occurred_at: datetime
    imported_at: datetime
    items: list[ExternalSaleItemRead]


class ExternalSalePaymentCreate(BaseModel):
    """A digital declaration linked to one imported external sale."""

    model_config = ConfigDict(extra="forbid")

    client_capture_id: UUID
    method: PaymentMethod
    amount: ExactNonNegativeMoney = Field(gt=0)
    currency: CurrencyCode
    occurred_at: AwareDatetime
