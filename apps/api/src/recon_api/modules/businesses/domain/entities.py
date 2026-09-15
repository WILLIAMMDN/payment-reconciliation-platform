"""Framework-independent business context entities."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
    MembershipStatus,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser


@dataclass(frozen=True, slots=True)
class Business:
    """Root owner of product data."""

    id: UUID
    name: str
    currency: str
    timezone: str
    operating_mode: BusinessOperatingMode
    created_at: datetime
    updated_at: datetime
    workflow_mode: BusinessWorkflowMode = BusinessWorkflowMode.FULL


@dataclass(frozen=True, slots=True)
class Membership:
    """A user's role within one business."""

    id: UUID
    business_id: UUID
    user_id: UUID
    role: BusinessRole
    created_at: datetime
    status: MembershipStatus = MembershipStatus.ACTIVE
    updated_at: datetime | None = None


@dataclass(frozen=True, slots=True)
class BusinessContext:
    """Validated user, business, and role for one protected operation."""

    current_user: CurrentUser
    current_business: Business
    membership: Membership
