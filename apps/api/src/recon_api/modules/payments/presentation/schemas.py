"""Strict HTTP schemas for the VS01 cash Payment command."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentVerificationStatus


class CashPaymentCreate(BaseModel):
    """One full cash tender for one Sale; Shift is server-derived."""

    model_config = ConfigDict(extra="forbid")

    sale_id: UUID
    method: Literal[PaymentMethod.CASH]
    amount: ExactNonNegativeMoney
    currency: CurrencyCode


class PaymentAllocationRead(BaseModel):
    """The one immutable full allocation returned with a cash Payment."""

    model_config = ConfigDict(frozen=True)

    payment_id: UUID
    sale_id: UUID
    allocated_amount: ExactNonNegativeMoney
    currency: CurrencyCode


class CashPaymentRead(BaseModel):
    """Public cash Payment with its atomically persisted allocation."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    created_by_user_id: UUID
    method: Literal[PaymentMethod.CASH]
    amount: ExactNonNegativeMoney
    currency: CurrencyCode
    verification_status: Literal[PaymentVerificationStatus.RECORDED]
    occurred_at: datetime
    created_at: datetime
    allocation: PaymentAllocationRead
