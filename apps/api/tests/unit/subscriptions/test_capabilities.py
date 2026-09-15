"""Unit tests for central semantic entitlement resolution."""

from datetime import UTC, datetime
from uuid import uuid4

from recon_api.modules.subscriptions.application.capabilities import CapabilityResolver
from recon_api.modules.subscriptions.domain.entities import (
    BusinessSubscription,
    Entitlement,
    Plan,
)
from recon_api.modules.subscriptions.domain.enums import (
    EntitlementValueType,
    SubscriptionStatus,
)


def _subscription(
    *,
    plan_active: bool = True,
    subscription_status: SubscriptionStatus = SubscriptionStatus.ACTIVE,
) -> BusinessSubscription:
    now = datetime.now(UTC)
    plan_id = uuid4()
    entitlements = (
        Entitlement(
            id=uuid4(),
            plan_id=plan_id,
            key="reports.basic",
            display_name="Reportes básicos",
            description=None,
            value_type=EntitlementValueType.BOOLEAN,
            boolean_value=True,
            limit_value=None,
            is_visible=True,
            sort_order=0,
        ),
        Entitlement(
            id=uuid4(),
            plan_id=plan_id,
            key="exports.enabled",
            display_name="Exportaciones",
            description=None,
            value_type=EntitlementValueType.BOOLEAN,
            boolean_value=False,
            limit_value=None,
            is_visible=True,
            sort_order=1,
        ),
        Entitlement(
            id=uuid4(),
            plan_id=plan_id,
            key="team.users",
            display_name="Usuarios del equipo",
            description=None,
            value_type=EntitlementValueType.LIMIT,
            boolean_value=None,
            limit_value=5,
            is_visible=True,
            sort_order=2,
        ),
    )
    return BusinessSubscription(
        id=uuid4(),
        business_id=uuid4(),
        plan=Plan(
            id=plan_id,
            code="TEST_PLAN",
            display_name="Plan de prueba",
            description=None,
            is_active=plan_active,
            is_visible=True,
            sort_order=0,
            created_at=now,
            updated_at=now,
            entitlements=entitlements,
        ),
        status=subscription_status,
        created_at=now,
        updated_at=now,
    )


def test_resolves_boolean_and_limit_entitlements_by_semantic_key() -> None:
    resolver = CapabilityResolver(_subscription(), usage_by_key={"team.users": 3})

    assert resolver.has_entitlement("reports.basic") is True
    assert resolver.is_feature_available("reports.basic") is True
    assert resolver.is_feature_available("exports.enabled") is False
    assert resolver.limit_for("team.users") == 5
    assert resolver.usage_for("team.users") == 3


def test_missing_entitlement_and_unmeasured_usage_are_not_invented() -> None:
    resolver = CapabilityResolver(_subscription())

    assert resolver.has_entitlement("unknown.feature") is False
    assert resolver.limit_for("unknown.feature") is None
    assert resolver.usage_for("team.users") is None
    assert resolver.is_feature_available("unknown.feature") is False


def test_inactive_plan_or_subscription_disables_capability_without_erasing_definition() -> None:
    inactive_plan = CapabilityResolver(_subscription(plan_active=False))
    inactive_subscription = CapabilityResolver(
        _subscription(subscription_status=SubscriptionStatus.INACTIVE)
    )

    assert inactive_plan.has_entitlement("reports.basic") is True
    assert inactive_plan.is_feature_available("reports.basic") is False
    assert inactive_plan.limit_for("team.users") == 5
    assert inactive_subscription.is_feature_available("reports.basic") is False


def test_business_without_subscription_has_no_capabilities() -> None:
    resolver = CapabilityResolver(None)

    assert resolver.has_entitlement("reports.basic") is False
    assert resolver.limit_for("team.users") is None
    assert resolver.usage_for("team.users") is None
    assert resolver.is_feature_available("reports.basic") is False
