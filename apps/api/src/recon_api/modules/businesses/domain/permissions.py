"""Canonical permissions and effective role/workflow authorization policy."""

from enum import StrEnum
from typing import Final

from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode


class Permission(StrEnum):
    """Canonical actions protected by role-based authorization."""

    # Operational permissions (enforced in v1)
    CREATE_BRANCH = "create_branch"
    VIEW_BRANCH = "view_branch"
    CREATE_REGISTER = "create_register"
    VIEW_REGISTER = "view_register"
    OPEN_SHIFT = "open_shift"
    VIEW_SHIFT = "view_shift"
    VIEW_SALE = "view_sale"
    VIEW_PAYMENT = "view_payment"
    MANAGE_MEMBERS = "manage_members"
    MANAGE_BUSINESS = "manage_business"
    MANAGE_BUSINESS_SETTINGS = "manage_business_settings"
    MANAGE_BRANCH = "manage_branch"
    MANAGE_REGISTER = "manage_register"
    MANAGE_POS_INTEGRATION = "manage_pos_integration"
    VIEW_EXTERNAL_SALE = "view_external_sale"
    IMPORT_EXTERNAL_SALE = "import_external_sale"
    MATCH_EXTERNAL_PAYMENT = "match_external_payment"
    VIEW_SUBSCRIPTION = "view_subscription"
    MANAGE_SUBSCRIPTION = "manage_subscription"

    # Financial permissions (enforced in FIN-001 / FIN-002 / VS02)
    CREATE_SALE = "create_sale"
    CREATE_CASH_PAYMENT = "create_cash_payment"
    CREATE_DIGITAL_PAYMENT = "create_digital_payment"
    CREATE_PAYMENT_EVIDENCE = "create_payment_evidence"
    REVIEW_PAYMENT_EVIDENCE = "review_payment_evidence"
    CREATE_CASH_MOVEMENT = "create_cash_movement"
    REVERSE_CASH_MOVEMENT = "reverse_cash_movement"
    DECLARE_OBSERVED_CASH = "declare_observed_cash"
    CLOSE_SHIFT = "close_shift"
    VIEW_FINANCIAL_AUDIT = "view_financial_audit"
    RESOLVE_RECONCILIATION_ANOMALY = "resolve_reconciliation_anomaly"


# Base static permissions granted by membership role.
# Note on CONDITIONAL actions for WORKER:
# - CREATE_CASH_MOVEMENT: allowed only for routine movements (CASH_IN, PAYOUT, CASH_DROP)
#   on an open shift operated by the worker; REVERSAL is strictly prohibited.
# - DECLARE_OBSERVED_CASH: allowed only for the shift opened/operated by the worker.
# - CLOSE_SHIFT: allowed only for the shift opened/operated by the worker, with counted
#   cash submitted atomically.
# At the route gate level, the worker is granted access so the domain operation can
# evaluate the condition. Actions marked DENY (e.g. REVERSE_CASH_MOVEMENT, CREATE_BRANCH)
# are rejected unconditionally at the gate.
ROLE_PERMISSIONS: Final[dict[BusinessRole, frozenset[Permission]]] = {
    BusinessRole.OWNER: frozenset(
        {
            Permission.CREATE_BRANCH,
            Permission.VIEW_BRANCH,
            Permission.CREATE_REGISTER,
            Permission.VIEW_REGISTER,
            Permission.OPEN_SHIFT,
            Permission.VIEW_SHIFT,
            Permission.VIEW_SALE,
            Permission.VIEW_PAYMENT,
            Permission.MANAGE_MEMBERS,
            Permission.MANAGE_BUSINESS,
            Permission.MANAGE_BUSINESS_SETTINGS,
            Permission.MANAGE_BRANCH,
            Permission.MANAGE_REGISTER,
            Permission.MANAGE_POS_INTEGRATION,
            Permission.VIEW_EXTERNAL_SALE,
            Permission.IMPORT_EXTERNAL_SALE,
            Permission.MATCH_EXTERNAL_PAYMENT,
            Permission.VIEW_SUBSCRIPTION,
            Permission.MANAGE_SUBSCRIPTION,
            Permission.CREATE_SALE,
            Permission.CREATE_CASH_PAYMENT,
            Permission.CREATE_DIGITAL_PAYMENT,
            Permission.CREATE_PAYMENT_EVIDENCE,
            Permission.REVIEW_PAYMENT_EVIDENCE,
            Permission.CREATE_CASH_MOVEMENT,
            Permission.REVERSE_CASH_MOVEMENT,
            Permission.DECLARE_OBSERVED_CASH,
            Permission.CLOSE_SHIFT,
            Permission.VIEW_FINANCIAL_AUDIT,
            Permission.RESOLVE_RECONCILIATION_ANOMALY,
        }
    ),
    BusinessRole.ADMIN: frozenset(
        {
            Permission.CREATE_BRANCH,
            Permission.VIEW_BRANCH,
            Permission.CREATE_REGISTER,
            Permission.VIEW_REGISTER,
            Permission.OPEN_SHIFT,
            Permission.VIEW_SHIFT,
            Permission.VIEW_SALE,
            Permission.VIEW_PAYMENT,
            Permission.MANAGE_BUSINESS_SETTINGS,
            Permission.MANAGE_BRANCH,
            Permission.MANAGE_REGISTER,
            Permission.MANAGE_POS_INTEGRATION,
            Permission.VIEW_EXTERNAL_SALE,
            Permission.IMPORT_EXTERNAL_SALE,
            Permission.MATCH_EXTERNAL_PAYMENT,
            Permission.VIEW_SUBSCRIPTION,
            Permission.CREATE_SALE,
            Permission.CREATE_CASH_PAYMENT,
            Permission.CREATE_DIGITAL_PAYMENT,
            Permission.CREATE_PAYMENT_EVIDENCE,
            Permission.REVIEW_PAYMENT_EVIDENCE,
            Permission.CREATE_CASH_MOVEMENT,
            Permission.REVERSE_CASH_MOVEMENT,
            Permission.DECLARE_OBSERVED_CASH,
            Permission.CLOSE_SHIFT,
            Permission.VIEW_FINANCIAL_AUDIT,
            Permission.RESOLVE_RECONCILIATION_ANOMALY,
        }
    ),
    BusinessRole.WORKER: frozenset(
        {
            Permission.VIEW_BRANCH,
            Permission.VIEW_REGISTER,
            Permission.OPEN_SHIFT,
            Permission.VIEW_SHIFT,
            Permission.VIEW_SALE,
            Permission.VIEW_PAYMENT,
            Permission.VIEW_EXTERNAL_SALE,
            Permission.MATCH_EXTERNAL_PAYMENT,
            Permission.CREATE_SALE,
            Permission.CREATE_CASH_PAYMENT,
            Permission.CREATE_DIGITAL_PAYMENT,
            Permission.CREATE_PAYMENT_EVIDENCE,
            Permission.REVIEW_PAYMENT_EVIDENCE,
            Permission.CREATE_CASH_MOVEMENT,
            Permission.DECLARE_OBSERVED_CASH,
            Permission.CLOSE_SHIFT,
        }
    ),
}


# Product capabilities available inside each workflow. Effective authorization is
# the intersection of this set and ROLE_PERMISSIONS. FULL deliberately names every
# permission so adding a new capability requires an explicit workflow decision.
WORKFLOW_PERMISSIONS: Final[dict[BusinessWorkflowMode, frozenset[Permission]]] = {
    BusinessWorkflowMode.FULL: frozenset(Permission),
    BusinessWorkflowMode.DIGITAL_ONLY: frozenset(
        {
            Permission.CREATE_BRANCH,
            Permission.VIEW_BRANCH,
            Permission.VIEW_PAYMENT,
            Permission.MANAGE_MEMBERS,
            Permission.MANAGE_BUSINESS,
            Permission.MANAGE_BUSINESS_SETTINGS,
            Permission.MANAGE_BRANCH,
            Permission.MANAGE_POS_INTEGRATION,
            Permission.VIEW_EXTERNAL_SALE,
            Permission.IMPORT_EXTERNAL_SALE,
            Permission.MATCH_EXTERNAL_PAYMENT,
            Permission.VIEW_SUBSCRIPTION,
            Permission.MANAGE_SUBSCRIPTION,
            Permission.CREATE_DIGITAL_PAYMENT,
            Permission.CREATE_PAYMENT_EVIDENCE,
            Permission.REVIEW_PAYMENT_EVIDENCE,
            Permission.VIEW_FINANCIAL_AUDIT,
        }
    ),
}


class AuthorizationPolicy:
    """Evaluates effective role and product-workflow permission decisions."""

    @staticmethod
    def has_permission(
        role: BusinessRole,
        permission: Permission,
        workflow_mode: BusinessWorkflowMode = BusinessWorkflowMode.FULL,
    ) -> bool:
        """Check whether both the membership role and workflow allow an action."""
        role_allowed = ROLE_PERMISSIONS.get(role, frozenset())
        workflow_allowed = WORKFLOW_PERMISSIONS.get(workflow_mode, frozenset())
        return permission in role_allowed and permission in workflow_allowed

    @staticmethod
    def permissions_for(
        role: BusinessRole,
        workflow_mode: BusinessWorkflowMode = BusinessWorkflowMode.FULL,
    ) -> tuple[Permission, ...]:
        """Return effective capabilities in canonical enum declaration order.

        Capabilities marked conditional in the policy remain included. Domain
        invariants still decide whether a concrete operation may proceed.
        """
        return tuple(
            permission
            for permission in Permission
            if AuthorizationPolicy.has_permission(role, permission, workflow_mode)
        )


def has_permission(
    role: BusinessRole,
    permission: Permission,
    workflow_mode: BusinessWorkflowMode = BusinessWorkflowMode.FULL,
) -> bool:
    """Convenience function to check one effective permission."""
    return AuthorizationPolicy.has_permission(role, permission, workflow_mode)
