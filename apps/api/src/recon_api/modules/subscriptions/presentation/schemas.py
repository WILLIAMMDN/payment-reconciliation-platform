"""Strict read models for subscription HTTP responses."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from recon_api.modules.subscriptions.application.capabilities import CapabilityResolver
from recon_api.modules.subscriptions.domain.entities import BusinessSubscription, Entitlement, Plan
from recon_api.modules.subscriptions.domain.enums import (
    EntitlementValueType,
    SubscriptionStatus,
)


class PlanEntitlementRead(BaseModel):
    """Typed entitlement definition from the operator-configured catalog."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    key: str
    display_name: str
    description: str | None
    value_type: EntitlementValueType
    boolean_value: bool | None
    limit_value: int | None
    is_visible: bool
    sort_order: int

    @classmethod
    def from_domain(cls, entitlement: Entitlement) -> "PlanEntitlementRead":
        return cls(
            key=entitlement.key,
            display_name=entitlement.display_name,
            description=entitlement.description,
            value_type=entitlement.value_type,
            boolean_value=entitlement.boolean_value,
            limit_value=entitlement.limit_value,
            is_visible=entitlement.is_visible,
            sort_order=entitlement.sort_order,
        )


class PlanRead(BaseModel):
    """Real plan catalog data; pricing is intentionally absent."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    code: str
    display_name: str
    description: str | None
    is_active: bool
    is_visible: bool
    sort_order: int
    entitlements: list[PlanEntitlementRead]

    @classmethod
    def from_domain(cls, plan: Plan) -> "PlanRead":
        return cls(
            id=plan.id,
            code=plan.code,
            display_name=plan.display_name,
            description=plan.description,
            is_active=plan.is_active,
            is_visible=plan.is_visible,
            sort_order=plan.sort_order,
            entitlements=[PlanEntitlementRead.from_domain(item) for item in plan.entitlements],
        )


class CapabilityRead(BaseModel):
    """Resolved semantic capability with optional measured usage."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    key: str
    display_name: str
    description: str | None
    value_type: EntitlementValueType
    enabled: bool
    boolean_value: bool | None
    limit: int | None
    usage: int | None = Field(
        description="Null until a real, deterministic usage source exists for this key."
    )
    is_visible: bool
    sort_order: int

    @classmethod
    def from_entitlement(
        cls, entitlement: Entitlement, resolver: CapabilityResolver
    ) -> "CapabilityRead":
        return cls(
            key=entitlement.key,
            display_name=entitlement.display_name,
            description=entitlement.description,
            value_type=entitlement.value_type,
            enabled=resolver.is_feature_available(entitlement.key),
            boolean_value=entitlement.boolean_value,
            limit=resolver.limit_for(entitlement.key),
            usage=resolver.usage_for(entitlement.key),
            is_visible=entitlement.is_visible,
            sort_order=entitlement.sort_order,
        )


class BusinessSubscriptionRead(BaseModel):
    """Current internal plan assignment for the active Business."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    status: SubscriptionStatus
    plan: PlanRead
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, subscription: BusinessSubscription) -> "BusinessSubscriptionRead":
        return cls(
            id=subscription.id,
            status=subscription.status,
            plan=PlanRead.from_domain(subscription.plan),
            created_at=subscription.created_at,
            updated_at=subscription.updated_at,
        )


class CurrentSubscriptionRead(BaseModel):
    """Tenant-scoped subscription summary safe for the business settings UI."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    business_id: UUID
    subscription: BusinessSubscriptionRead | None
    capabilities: list[CapabilityRead]
    billing_management_configured: Literal[False] = False

    @classmethod
    def from_domain(
        cls,
        *,
        business_id: UUID,
        subscription: BusinessSubscription | None,
    ) -> "CurrentSubscriptionRead":
        resolver = CapabilityResolver(subscription)
        capabilities = (
            [
                CapabilityRead.from_entitlement(entitlement, resolver)
                for entitlement in subscription.plan.entitlements
            ]
            if subscription is not None
            else []
        )
        return cls(
            business_id=business_id,
            subscription=(
                BusinessSubscriptionRead.from_domain(subscription)
                if subscription is not None
                else None
            ),
            capabilities=capabilities,
        )
