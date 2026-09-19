"""Unit tests for RBAC permissions and authorization policy."""

from http import HTTPStatus

import pytest

from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.domain.errors import PermissionDeniedError
from recon_api.modules.businesses.domain.permissions import (
    AuthorizationPolicy,
    Permission,
    has_permission,
)


def test_owner_has_all_operational_and_financial_permissions() -> None:
    for perm in Permission:
        assert has_permission(BusinessRole.OWNER, perm) is True
        assert AuthorizationPolicy.has_permission(BusinessRole.OWNER, perm) is True


def test_admin_has_expected_management_and_subscription_permissions() -> None:
    admin_denied = {
        Permission.MANAGE_MEMBERS,
        Permission.MANAGE_BUSINESS,
        Permission.MANAGE_SUBSCRIPTION,
    }
    for perm in Permission:
        expected = perm not in admin_denied
        assert has_permission(BusinessRole.ADMIN, perm) is expected
        assert AuthorizationPolicy.has_permission(BusinessRole.ADMIN, perm) is expected


@pytest.mark.parametrize(
    "permission",
    [
        Permission.VIEW_BRANCH,
        Permission.VIEW_REGISTER,
        Permission.OPEN_SHIFT,
        Permission.VIEW_SHIFT,
        Permission.VIEW_SALE,
        Permission.VIEW_PAYMENT,
        Permission.CREATE_SALE,
        Permission.CREATE_CASH_PAYMENT,
        Permission.CREATE_DIGITAL_PAYMENT,
        Permission.CREATE_PAYMENT_EVIDENCE,
        Permission.REVIEW_PAYMENT_EVIDENCE,
        Permission.CREATE_CASH_MOVEMENT,
        Permission.DECLARE_OBSERVED_CASH,
        Permission.CLOSE_SHIFT,
    ],
)
def test_worker_allowed_permissions(permission: Permission) -> None:
    assert has_permission(BusinessRole.WORKER, permission) is True


@pytest.mark.parametrize(
    "permission",
    [
        Permission.CREATE_BRANCH,
        Permission.CREATE_REGISTER,
        Permission.REVERSE_CASH_MOVEMENT,
        Permission.VIEW_FINANCIAL_AUDIT,
        Permission.MANAGE_MEMBERS,
        Permission.MANAGE_BUSINESS,
        Permission.MANAGE_BUSINESS_SETTINGS,
        Permission.MANAGE_BRANCH,
        Permission.MANAGE_REGISTER,
        Permission.VIEW_SUBSCRIPTION,
        Permission.MANAGE_SUBSCRIPTION,
    ],
)
def test_worker_denied_permissions(permission: Permission) -> None:
    assert has_permission(BusinessRole.WORKER, permission) is False


@pytest.mark.parametrize("role", [BusinessRole.OWNER, BusinessRole.ADMIN])
def test_owner_and_admin_can_manage_business_settings(role: BusinessRole) -> None:
    assert has_permission(role, Permission.MANAGE_BUSINESS_SETTINGS) is True


def test_worker_cannot_manage_business_settings() -> None:
    assert has_permission(BusinessRole.WORKER, Permission.MANAGE_BUSINESS_SETTINGS) is False


def test_permission_denied_error_structure() -> None:
    err = PermissionDeniedError(
        action=Permission.CREATE_BRANCH.value,
        role=BusinessRole.WORKER.value,
    )
    assert err.code == "permission_denied"
    assert err.status_code == HTTPStatus.FORBIDDEN
    assert err.public_detail == "Operation not permitted for the active role."
    assert "WORKER" in str(err)
    assert "create_branch" in str(err)


@pytest.mark.parametrize("role", list(BusinessRole))
def test_full_workflow_preserves_role_permissions(role: BusinessRole) -> None:
    assert AuthorizationPolicy.permissions_for(role, BusinessWorkflowMode.FULL) == tuple(
        permission for permission in Permission if has_permission(role, permission)
    )


@pytest.mark.parametrize("role", list(BusinessRole))
@pytest.mark.parametrize(
    "permission",
    [
        Permission.CREATE_SALE,
        Permission.VIEW_SALE,
        Permission.CREATE_CASH_PAYMENT,
        Permission.CREATE_REGISTER,
        Permission.VIEW_REGISTER,
        Permission.MANAGE_REGISTER,
        Permission.OPEN_SHIFT,
        Permission.VIEW_SHIFT,
        Permission.CREATE_CASH_MOVEMENT,
        Permission.REVERSE_CASH_MOVEMENT,
        Permission.DECLARE_OBSERVED_CASH,
        Permission.CLOSE_SHIFT,
    ],
)
def test_digital_only_removes_sale_and_physical_cash_capabilities(
    role: BusinessRole,
    permission: Permission,
) -> None:
    assert has_permission(role, permission, BusinessWorkflowMode.DIGITAL_ONLY) is False


@pytest.mark.parametrize("role", list(BusinessRole))
@pytest.mark.parametrize(
    "permission",
    [
        Permission.VIEW_PAYMENT,
        Permission.VIEW_EXTERNAL_SALE,
        Permission.MATCH_EXTERNAL_PAYMENT,
        Permission.CREATE_DIGITAL_PAYMENT,
        Permission.CREATE_PAYMENT_EVIDENCE,
        Permission.REVIEW_PAYMENT_EVIDENCE,
    ],
)
def test_digital_only_preserves_role_valid_digital_capabilities(
    role: BusinessRole,
    permission: Permission,
) -> None:
    assert has_permission(role, permission, BusinessWorkflowMode.DIGITAL_ONLY) is True


def test_digital_only_worker_receives_only_role_valid_workflow_capabilities() -> None:
    assert AuthorizationPolicy.permissions_for(
        BusinessRole.WORKER,
        BusinessWorkflowMode.DIGITAL_ONLY,
    ) == (
        Permission.VIEW_BRANCH,
        Permission.VIEW_PAYMENT,
        Permission.VIEW_EXTERNAL_SALE,
        Permission.MATCH_EXTERNAL_PAYMENT,
        Permission.CREATE_DIGITAL_PAYMENT,
        Permission.CREATE_PAYMENT_EVIDENCE,
        Permission.REVIEW_PAYMENT_EVIDENCE,
    )
