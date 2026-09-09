"""Framework-independent cash Payment and allocation facts."""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentVerificationStatus


@dataclass(frozen=True, slots=True)
class PaymentAllocation:
    """The full immutable allocation of one VS01 cash Payment."""

    payment_id: UUID
    sale_id: UUID
    allocated_amount: Decimal
    currency: str


@dataclass(frozen=True, slots=True)
class Payment:
    """A recorded physical cash tender."""

    id: UUID
    business_id: UUID
    shift_id: UUID
    created_by_user_id: UUID
    method: PaymentMethod
    amount: Decimal
    currency: str
    verification_status: PaymentVerificationStatus
    occurred_at: datetime
    created_at: datetime
