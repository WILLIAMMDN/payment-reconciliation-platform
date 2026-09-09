"""Strict HTTP schemas for CashMovement commands."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from recon_api.core.money import CurrencyCode, ExactNonNegativeMoney
from recon_api.modules.cash_movements.domain.enums import CashMovementType


class CashMovementCreate(BaseModel):
    """Payload for a non-reversal drawer movement."""

    model_config = ConfigDict(extra="forbid")

    shift_id: UUID
    type: Literal[
        CashMovementType.CASH_IN,
        CashMovementType.PAYOUT,
        CashMovementType.CASH_DROP,
    ]
    amount: ExactNonNegativeMoney
    currency: CurrencyCode
    reason: str

    @field_validator("reason")
    @classmethod
    def reason_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Reason cannot be blank.")
        return value


class CashMovementReversalCreate(BaseModel):
    """Payload for an exact linked compensating movement."""

    model_config = ConfigDict(extra="forbid")

    reason: str

    @field_validator("reason")
    @classmethod
    def reason_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Reason cannot be blank.")
        return value


class CashMovementRead(BaseModel):
    """Public immutable CashMovement representation."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    type: CashMovementType
    amount: ExactNonNegativeMoney
    currency: CurrencyCode
    reason: str
    reverses_cash_movement_id: UUID | None
    created_by_user_id: UUID
    occurred_at: datetime
    created_at: datetime
