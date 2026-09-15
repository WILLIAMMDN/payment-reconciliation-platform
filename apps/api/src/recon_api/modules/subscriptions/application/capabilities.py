"""Central semantic capability resolution for a business subscription."""

from collections.abc import Mapping

from recon_api.modules.subscriptions.domain.entities import (
    BusinessSubscription,
    Entitlement,
)
from recon_api.modules.subscriptions.domain.enums import (
    EntitlementValueType,
    SubscriptionStatus,
)


class CapabilityResolver:
    """Resolve semantic capabilities without branching on commercial plan codes."""

    def __init__(
        self,
        subscription: BusinessSubscription | None,
        usage_by_key: Mapping[str, int] | None = None,
    ) -> None:
        self._subscription = subscription
        self._usage_by_key = usage_by_key or {}
        self._entitlements = (
            {item.key: item for item in subscription.plan.entitlements}
            if subscription is not None
            else {}
        )

    def has_entitlement(self, key: str) -> bool:
        """Report whether the current plan defines the semantic key."""
        return key in self._entitlements

    def limit_for(self, key: str) -> int | None:
        """Return the configured non-negative limit, if this is a limit entitlement."""
        entitlement = self._entitlements.get(key)
        if entitlement is None or entitlement.value_type is not EntitlementValueType.LIMIT:
            return None
        return entitlement.limit_value

    def usage_for(self, key: str) -> int | None:
        """Return measured usage only when a real usage source supplied it."""
        if key not in self._entitlements:
            return None
        return self._usage_by_key.get(key)

    def is_feature_available(self, key: str) -> bool:
        """Resolve configured availability without performing RBAC authorization."""
        entitlement = self._entitlements.get(key)
        if entitlement is None or not self._subscription_available():
            return False
        if entitlement.value_type is EntitlementValueType.BOOLEAN:
            return entitlement.boolean_value is True
        return entitlement.limit_value is not None and entitlement.limit_value > 0

    def entitlement(self, key: str) -> Entitlement | None:
        """Return the typed definition for presentation and diagnostics."""
        return self._entitlements.get(key)

    def _subscription_available(self) -> bool:
        subscription = self._subscription
        return (
            subscription is not None
            and subscription.status is SubscriptionStatus.ACTIVE
            and subscription.plan.is_active
        )
