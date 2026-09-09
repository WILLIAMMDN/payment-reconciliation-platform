"""FastAPI dependencies that establish a validated business context."""

from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.businesses.application.resolve_context import ResolveBusinessContext
from recon_api.modules.businesses.domain.entities import Business, BusinessContext
from recon_api.modules.businesses.domain.errors import PermissionDeniedError
from recon_api.modules.businesses.domain.permissions import Permission, has_permission
from recon_api.modules.businesses.infrastructure.repositories import (
    SqlAlchemyBusinessContextRepository,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser
from recon_api.modules.identity_access.presentation.dependencies import get_current_user


async def get_business_context(
    requested_business_id: Annotated[UUID, Header(alias="X-Business-Id")],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_database_session)],
) -> BusinessContext:
    """Validate membership before exposing business ownership to an operation."""
    repository = SqlAlchemyBusinessContextRepository(session)
    return await ResolveBusinessContext(repository).execute(
        current_user=current_user,
        requested_business_id=requested_business_id,
    )


async def get_current_business(
    context: Annotated[BusinessContext, Depends(get_business_context)],
) -> Business:
    """Expose the validated current business to protected endpoints."""
    return context.current_business


class RequirePermission:
    """FastAPI dependency to enforce business permissions on the active BusinessContext."""

    def __init__(self, permission: Permission) -> None:
        self.permission = permission

    async def __call__(
        self,
        context: Annotated[BusinessContext, Depends(get_business_context)],
    ) -> BusinessContext:
        if not has_permission(context.membership.role, self.permission):
            raise PermissionDeniedError(
                action=self.permission.value,
                role=context.membership.role.value,
            )
        return context


def require_permission(permission: Permission) -> RequirePermission:
    """Convenience factory returning a RequirePermission dependency callable."""
    return RequirePermission(permission)


class RequirePermissions:
    """Enforce every permission needed by one compound operation."""

    def __init__(self, *permissions: Permission) -> None:
        self.permissions = permissions

    async def __call__(
        self,
        context: Annotated[BusinessContext, Depends(get_business_context)],
    ) -> BusinessContext:
        for permission in self.permissions:
            if not has_permission(context.membership.role, permission):
                raise PermissionDeniedError(
                    action=permission.value,
                    role=context.membership.role.value,
                )
        return context


def require_permissions(*permissions: Permission) -> RequirePermissions:
    """Return a dependency that requires all supplied canonical permissions."""
    return RequirePermissions(*permissions)
