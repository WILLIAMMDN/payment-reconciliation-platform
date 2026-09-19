"""Strict HTTP schemas for external POS integrations."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.pos_integrations.domain.enums import (
    ExternalSaleMatchSource,
    PosConnectionMode,
    PosIntegrationStatus,
)

PositiveQuantity = Annotated[Decimal, Field(gt=0, max_digits=18, decimal_places=3)]


class PosIntegrationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    provider_name: str | None = Field(default=None, max_length=200)
    connection_mode: PosConnectionMode

    @field_validator("name", "provider_name")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Text values must not be blank.")
        return stripped


class PosIntegrationRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    name: str
    provider_name: str | None
    connection_mode: PosConnectionMode
    status: PosIntegrationStatus
    created_at: datetime
    updated_at: datetime


class PosLocationMappingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_branch_key: str = Field(min_length=1, max_length=200)
    external_register_key: str = Field(min_length=1, max_length=200)
    branch_id: UUID
    register_id: UUID

    @field_validator("external_branch_key", "external_register_key")
    @classmethod
    def strip_mapping_key(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Mapping keys must not be blank.")
        return stripped


class PosLocationMappingRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    integration_id: UUID
    branch_id: UUID
    register_id: UUID
    external_branch_key: str
    external_register_key: str
    created_at: datetime


class ExternalSaleItemImport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    line_number: int = Field(gt=0)
    external_product_id: str | None = Field(default=None, max_length=200)
    sku: str | None = Field(default=None, max_length=200)
    description: str = Field(min_length=1, max_length=500)
    quantity: PositiveQuantity
    unit_price: ExactNonNegativeMoney
    line_total: ExactNonNegativeMoney

    @field_validator("description", "external_product_id", "sku")
    @classmethod
    def strip_item_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Item text values must not be blank.")
        return stripped


class ExternalSaleImport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_sale_id: str = Field(min_length=1, max_length=200)
    receipt_number: str | None = Field(default=None, max_length=200)
    external_branch_key: str = Field(min_length=1, max_length=200)
    external_register_key: str = Field(min_length=1, max_length=200)
    total_amount: ExactNonNegativeMoney = Field(gt=0)
    currency: CurrencyCode
    occurred_at: AwareDatetime
    items: list[ExternalSaleItemImport] = Field(default_factory=list, max_length=500)

    @field_validator(
        "external_sale_id",
        "receipt_number",
        "external_branch_key",
        "external_register_key",
    )
    @classmethod
    def strip_sale_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        if not stripped:
            raise ValueError("Sale identifiers must not be blank.")
        return stripped


class ExternalSaleItemRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    line_number: int
    external_product_id: str | None
    sku: str | None
    description: str
    quantity: Decimal
    unit_price: ExactNonNegativeMoney
    line_total: ExactNonNegativeMoney


class ExternalSaleRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    integration_id: UUID
    mapping_id: UUID
    branch_id: UUID
    register_id: UUID
    external_sale_id: str
    receipt_number: str | None
    total_amount: ExactNonNegativeMoney
    currency: CurrencyCode
    occurred_at: datetime
    imported_at: datetime
    items: list[ExternalSaleItemRead] = Field(default_factory=list)
    matched_payment_id: UUID | None = None
    payment_evidence_count: int = Field(default=0, ge=0)


class ExternalSalePaymentMatchCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    payment_id: UUID


class ExternalSalePaymentMatchRead(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    external_sale_record_id: UUID
    payment_id: UUID
    source: ExternalSaleMatchSource
    matched_by_user_id: UUID
    matched_at: datetime
