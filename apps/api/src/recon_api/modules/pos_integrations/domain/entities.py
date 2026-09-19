"""Framework-independent facts for POS integrations."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.pos_integrations.domain.enums import (
    ExternalSaleMatchSource,
    PosConnectionMode,
    PosIntegrationStatus,
)


@dataclass(frozen=True, slots=True)
class PosIntegration:
    id: UUID
    business_id: UUID
    created_by_user_id: UUID
    name: str
    provider_name: str | None
    connection_mode: PosConnectionMode
    status: PosIntegrationStatus
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class PosLocationMapping:
    id: UUID
    business_id: UUID
    integration_id: UUID
    branch_id: UUID
    register_id: UUID
    external_branch_key: str
    external_register_key: str
    created_at: datetime


@dataclass(frozen=True, slots=True)
class ExternalSaleItem:
    id: UUID
    line_number: int
    external_product_id: str | None
    sku: str | None
    description: str
    quantity: Decimal
    unit_price: Decimal
    line_total: Decimal


@dataclass(frozen=True, slots=True)
class ExternalSale:
    id: UUID
    business_id: UUID
    integration_id: UUID
    mapping_id: UUID
    branch_id: UUID
    register_id: UUID
    external_sale_id: str
    receipt_number: str | None
    total_amount: Decimal
    currency: str
    occurred_at: datetime
    imported_at: datetime
    payload_hash: str
    items: tuple[ExternalSaleItem, ...] = ()
    matched_payment_id: UUID | None = None
    payment_evidence_count: int = 0


@dataclass(frozen=True, slots=True)
class ExternalSalePaymentMatch:
    id: UUID
    business_id: UUID
    external_sale_record_id: UUID
    payment_id: UUID
    source: ExternalSaleMatchSource
    matched_by_user_id: UUID
    matched_at: datetime
