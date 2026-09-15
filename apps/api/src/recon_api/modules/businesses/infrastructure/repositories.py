"""SQLAlchemy implementation of tenant-safe business lookups."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
from recon_api.modules.businesses.domain.enums import MembershipStatus
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.identity_access.domain.entities import CurrentUser


class SqlAlchemyBusinessContextRepository:
    """Resolve only businesses joined through the requesting user's membership."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_for_membership(
        self, *, user_id: UUID, business_id: UUID
    ) -> BusinessContext | None:
        statement = (
            select(BusinessRecord, MembershipRecord)
            .join(MembershipRecord, MembershipRecord.business_id == BusinessRecord.id)
            .where(
                BusinessRecord.id == business_id,
                MembershipRecord.user_id == user_id,
                MembershipRecord.status == MembershipStatus.ACTIVE,
            )
        )
        row = (await self._session.execute(statement)).one_or_none()
        if row is None:
            return None

        business_record, membership_record = row
        return BusinessContext(
            current_user=CurrentUser(id=user_id),
            current_business=self._to_business(business_record),
            membership=self._to_membership(membership_record),
        )

    async def list_for_user(self, *, user_id: UUID) -> Sequence[BusinessContext]:
        """List only businesses joined through the requesting user's memberships."""
        statement = (
            select(BusinessRecord, MembershipRecord)
            .join(MembershipRecord, MembershipRecord.business_id == BusinessRecord.id)
            .where(
                MembershipRecord.user_id == user_id,
                MembershipRecord.status == MembershipStatus.ACTIVE,
            )
            .order_by(BusinessRecord.name, BusinessRecord.id)
        )
        rows = (await self._session.execute(statement)).all()
        current_user = CurrentUser(id=user_id)
        return [
            BusinessContext(
                current_user=current_user,
                current_business=self._to_business(business_record),
                membership=self._to_membership(membership_record),
            )
            for business_record, membership_record in rows
        ]

    @staticmethod
    def _to_business(record: BusinessRecord) -> Business:
        return Business(
            id=record.id,
            name=record.name,
            currency=record.currency,
            timezone=record.timezone,
            operating_mode=record.operating_mode,
            workflow_mode=record.workflow_mode,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )

    @staticmethod
    def _to_membership(record: MembershipRecord) -> Membership:
        return Membership(
            id=record.id,
            business_id=record.business_id,
            user_id=record.user_id,
            role=record.role,
            status=record.status,
            created_at=record.created_at,
            updated_at=record.updated_at,
        )


class SqlAlchemyBusinessAdministrationRepository:
    """Locked Business persistence for audited administrative changes."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_for_update(self, *, business_id: UUID) -> Business | None:
        record = await self._session.scalar(
            select(BusinessRecord)
            .where(BusinessRecord.id == business_id)
            .with_for_update()
        )
        return (
            SqlAlchemyBusinessContextRepository._to_business(record)
            if record is not None
            else None
        )

    async def update(self, business: Business) -> Business:
        record = await self._session.get(BusinessRecord, business.id)
        if record is None:
            return business
        record.name = business.name
        record.timezone = business.timezone
        record.operating_mode = business.operating_mode
        record.workflow_mode = business.workflow_mode
        record.updated_at = business.updated_at
        await self._session.flush()
        return SqlAlchemyBusinessContextRepository._to_business(record)
