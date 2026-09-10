"""Business context application operation tests."""

import asyncio
from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.businesses.application.resolve_context import ResolveBusinessContext
from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessRole
from recon_api.modules.businesses.domain.errors import BusinessAccessDeniedError
from recon_api.modules.identity_access.domain.entities import CurrentUser


class StubBusinessContextRepository:
    def __init__(self, context: BusinessContext | None) -> None:
        self.context = context
        self.requested_lookup: tuple[UUID, UUID] | None = None

    async def find_for_membership(
        self, *, user_id: UUID, business_id: UUID
    ) -> BusinessContext | None:
        self.requested_lookup = (user_id, business_id)
        return self.context

    async def list_for_user(self, *, user_id: UUID) -> Sequence[BusinessContext]:
        return [self.context] if self.context is not None else []


def _context() -> BusinessContext:
    now = datetime.now(UTC)
    user = CurrentUser(id=uuid4())
    business = Business(
        id=uuid4(),
        name="Bodega Norte",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.SOLO,
        created_at=now,
        updated_at=now,
    )
    membership = Membership(
        id=uuid4(),
        business_id=business.id,
        user_id=user.id,
        role=BusinessRole.OWNER,
        created_at=now,
    )
    return BusinessContext(
        current_user=user,
        current_business=business,
        membership=membership,
    )


def test_owner_can_resolve_the_exact_membership_business() -> None:
    context = _context()
    repository = StubBusinessContextRepository(context)

    resolved = asyncio.run(
        ResolveBusinessContext(repository).execute(
            current_user=context.current_user,
            requested_business_id=context.current_business.id,
        )
    )

    assert resolved == context
    assert resolved.membership.role is BusinessRole.OWNER
    assert repository.requested_lookup == (
        context.current_user.id,
        context.current_business.id,
    )


def test_missing_membership_is_denied() -> None:
    repository = StubBusinessContextRepository(None)

    with pytest.raises(BusinessAccessDeniedError):
        asyncio.run(
            ResolveBusinessContext(repository).execute(
                current_user=CurrentUser(id=uuid4()),
                requested_business_id=uuid4(),
            )
        )
