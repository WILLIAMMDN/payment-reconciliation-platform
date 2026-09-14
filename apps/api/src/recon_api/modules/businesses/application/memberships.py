"""Application services for OWNER-managed business memberships."""

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import select

from recon_api.core.database.boundary import Database
from recon_api.modules.businesses.application.team_events import record_team_event
from recon_api.modules.businesses.domain.enums import BusinessRole, MembershipStatus
from recon_api.modules.businesses.domain.errors import (
    MembershipNotFoundError,
    OwnerMembershipProtectedError,
)
from recon_api.modules.businesses.infrastructure.models import MembershipRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord


def _member_json(record: MembershipRecord, user: UserRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "business_id": record.business_id,
        "user_id": record.user_id,
        "email": user.email,
        "role": record.role,
        "status": record.status,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


class ListMembers:
    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(self, *, business_id: UUID) -> Sequence[dict[str, Any]]:
        async with self._database.transaction() as session:
            rows = (
                await session.execute(
                    select(MembershipRecord, UserRecord)
                    .join(UserRecord, UserRecord.id == MembershipRecord.user_id)
                    .where(MembershipRecord.business_id == business_id)
                    .order_by(MembershipRecord.created_at, MembershipRecord.id)
                )
            ).all()
            return [_member_json(membership, user) for membership, user in rows]


class ChangeMember:
    """Change only ADMIN/WORKER role or ACTIVE/INACTIVE status in one transaction."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        *,
        business_id: UUID,
        membership_id: UUID,
        actor_user_id: UUID,
        role: BusinessRole | None,
        status: MembershipStatus | None,
        request_id: str,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            row = (
                await session.execute(
                    select(MembershipRecord, UserRecord)
                    .join(UserRecord, UserRecord.id == MembershipRecord.user_id)
                    .where(
                        MembershipRecord.id == membership_id,
                        MembershipRecord.business_id == business_id,
                    )
                    .with_for_update()
                )
            ).one_or_none()
            if row is None:
                raise MembershipNotFoundError
            membership, user = row
            if membership.role is BusinessRole.OWNER:
                raise OwnerMembershipProtectedError

            next_role = role or membership.role
            next_status = status or membership.status
            if next_role is membership.role and next_status is membership.status:
                return _member_json(membership, user)

            before = {
                "role": membership.role.value,
                "status": membership.status.value,
            }
            membership.role = next_role
            membership.status = next_status
            membership.updated_at = now
            after = {"role": next_role.value, "status": next_status.value}
            record_team_event(
                session,
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="Membership",
                entity_id=membership.id,
                action="MEMBERSHIP_UPDATED",
                event_type="business.membership.updated",
                occurred_at=now,
                request_id=request_id,
                before=before,
                after=after,
            )
            await session.flush()
            return _member_json(membership, user)
