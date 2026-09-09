"""HTTP presentation schemas for shift endpoints."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from recon_api.core.money import ExactNonNegativeMoney
from recon_api.modules.shifts.domain.entities import Shift
from recon_api.modules.shifts.domain.enums import ShiftStatus


class OpenShiftRequest(BaseModel):
    """Payload to open a new shift."""

    model_config = ConfigDict(extra="forbid")

    register_id: UUID
    opening_cash: ExactNonNegativeMoney


class ShiftRead(BaseModel):
    """Public representation of an operational shift."""

    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    business_id: UUID
    register_id: UUID
    opened_by_user_id: UUID
    closed_by_user_id: UUID | None
    opened_at: datetime
    closed_at: datetime | None
    opening_cash: ExactNonNegativeMoney
    currency: str
    status: ShiftStatus
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, shift: Shift) -> "ShiftRead":
        return cls(
            id=shift.id,
            business_id=shift.business_id,
            register_id=shift.register_id,
            opened_by_user_id=shift.opened_by_user_id,
            closed_by_user_id=shift.closed_by_user_id,
            opened_at=shift.opened_at,
            closed_at=shift.closed_at,
            opening_cash=shift.opening_cash,
            currency=shift.currency,
            status=shift.status,
            created_at=shift.created_at,
            updated_at=shift.updated_at,
        )
