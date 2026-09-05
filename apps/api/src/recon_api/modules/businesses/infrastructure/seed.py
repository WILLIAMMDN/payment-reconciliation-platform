"""Deterministic database seeding for local development and E2E verification."""

import asyncio
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.config.settings import get_settings
from recon_api.core.database.boundary import Database
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord

DEFAULT_DEV_BUSINESS_ID = UUID("00000000-0000-0000-0000-000000000001")
DEFAULT_DEV_USER_ID = UUID("00000000-0000-0000-0000-000000000002")
DEFAULT_DEV_BUSINESS_NAME = "Bodega San José"


async def seed_development_business(
    session: AsyncSession,
    *,
    business_id: UUID = DEFAULT_DEV_BUSINESS_ID,
    user_id: UUID = DEFAULT_DEV_USER_ID,
    business_name: str = DEFAULT_DEV_BUSINESS_NAME,
    role: BusinessRole = BusinessRole.OWNER,
) -> tuple[UserRecord, BusinessRecord, MembershipRecord]:
    """Ensure a deterministic development user, business, and membership exist."""
    user = await session.get(UserRecord, user_id)
    if user is None:
        user = UserRecord(id=user_id)
        session.add(user)

    business = await session.get(BusinessRecord, business_id)
    if business is None:
        business = BusinessRecord(
            id=business_id,
            name=business_name,
            currency="PEN",
            timezone="America/Lima",
        )
        session.add(business)

    await session.flush()

    membership_stmt = select(MembershipRecord).where(
        MembershipRecord.business_id == business_id,
        MembershipRecord.user_id == user_id,
    )
    membership = (await session.execute(membership_stmt)).scalar_one_or_none()
    if membership is None:
        membership = MembershipRecord(
            business_id=business_id,
            user_id=user_id,
            role=role,
        )
        session.add(membership)
        await session.flush()

    return user, business, membership


async def main() -> None:
    """Run seeding using application settings."""
    settings = get_settings()
    database = Database.from_settings(settings)
    try:
        async with database.transaction() as session:
            user, business, membership = await seed_development_business(session)
            print(f"Seeded dev user: {user.id}")
            print(f"Seeded dev business: {business.id} ({business.name})")
            print(f"Seeded dev membership: role={membership.role.value}")
    finally:
        await database.dispose()


if __name__ == "__main__":
    asyncio.run(main())
