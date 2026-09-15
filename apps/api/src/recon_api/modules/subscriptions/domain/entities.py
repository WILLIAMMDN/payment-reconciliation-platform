"""Framework-independent subscription entities."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from recon_api.modules.subscriptions.domain.enums import (
    EntitlementValueType,
    SubscriptionStatus,
)


@dataclass(frozen=True, slots=True)
class Entitlement:
    """One semantic capability configured on a plan."""

    id: UUID
    plan_id: UUID
    key: str
    display_name: str
    description: str | None
    value_type: EntitlementValueType
    boolean_value: bool | None
    limit_value: int | None
    is_visible: bool
    sort_order: int


@dataclass(frozen=True, slots=True)
class Plan:
    """Global product plan definition, never duplicated per business."""

    id: UUID
    code: str
    display_name: str
    description: str | None
    is_active: bool
    is_visible: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime
    entitlements: tuple[Entitlement, ...] = ()


@dataclass(frozen=True, slots=True)
class BusinessSubscription:
    """Current internal SaaS plan assignment for one Business tenant."""

    id: UUID
    business_id: UUID
    plan: Plan
    status: SubscriptionStatus
    created_at: datetime
    updated_at: datetime
