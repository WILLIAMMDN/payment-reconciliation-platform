"""SQLAlchemy implementation of business context lookup."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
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
            )
        )
        row = (await self._session.execute(statement)).one_or_none()
        if row is None:
            return None

        business_record, membership_record = row
        business = Business(
            id=business_record.id,
            name=business_record.name,
            currency=business_record.currency,
            timezone=business_record.timezone,
            created_at=business_record.created_at,
            updated_at=business_record.updated_at,
        )
        membership = Membership(
            id=membership_record.id,
            business_id=membership_record.business_id,
            user_id=membership_record.user_id,
            role=membership_record.role,
            created_at=membership_record.created_at,
        )
        return BusinessContext(
            current_user=CurrentUser(id=user_id),
            current_business=business,
            membership=membership,
        )
