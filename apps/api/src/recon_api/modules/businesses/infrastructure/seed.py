"""Deterministic database seeding for local development and E2E verification."""

import asyncio
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.config.settings import get_settings
from recon_api.core.database.boundary import Database
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord

DEFAULT_DEV_BUSINESS_ID = UUID("00000000-0000-0000-0000-000000000001")
DEFAULT_DEV_USER_ID = UUID("00000000-0000-0000-0000-000000000002")
DEFAULT_DEV_BUSINESS_NAME = "Bodega San José"
DEFAULT_DEV_BRANCH_ID = UUID("00000000-0000-0000-0000-000000000010")
DEFAULT_DEV_BRANCH_NAME = "Sucursal Principal"
DEFAULT_DEV_REGISTER_ID = UUID("00000000-0000-0000-0000-000000000020")
DEFAULT_DEV_REGISTER_NAME = "Caja 01"
DEFAULT_DEV_REGISTER_CODE = "CAJA-01"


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


async def seed_development_operational_context(
    session: AsyncSession,
    *,
    business_id: UUID = DEFAULT_DEV_BUSINESS_ID,
    branch_id: UUID = DEFAULT_DEV_BRANCH_ID,
    branch_name: str = DEFAULT_DEV_BRANCH_NAME,
    register_id: UUID = DEFAULT_DEV_REGISTER_ID,
    register_name: str = DEFAULT_DEV_REGISTER_NAME,
    register_code: str = DEFAULT_DEV_REGISTER_CODE,
) -> tuple[BranchRecord, RegisterRecord]:
    """Ensure a deterministic operational branch and cash register exist."""
    branch = await session.get(BranchRecord, branch_id)
    if branch is None:
        branch = BranchRecord(
            id=branch_id,
            business_id=business_id,
            name=branch_name,
            address_text="Av. Principal 123, Lima",
            status="ACTIVE",
        )
        session.add(branch)
        await session.flush()

    register = await session.get(RegisterRecord, register_id)
    if register is None:
        register = RegisterRecord(
            id=register_id,
            business_id=business_id,
            branch_id=branch_id,
            name=register_name,
            code=register_code,
            status="ACTIVE",
        )
        session.add(register)
        await session.flush()

    return branch, register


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

            branch, register = await seed_development_operational_context(session)
            print(f"Seeded dev branch: {branch.id} ({branch.name})")
            print(f"Seeded dev register: {register.id} ({register.name}, code={register.code})")
    finally:
        await database.dispose()


if __name__ == "__main__":
    asyncio.run(main())
