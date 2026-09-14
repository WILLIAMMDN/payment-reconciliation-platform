"""Application services for the business invitation lifecycle."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.boundary import Database
from recon_api.modules.businesses.application.team_events import record_team_event
from recon_api.modules.businesses.domain.enums import (
    BusinessRole,
    InvitationStatus,
    MembershipStatus,
)
from recon_api.modules.businesses.domain.errors import (
    AuthenticatedEmailRequiredError,
    DuplicateInvitationError,
    InvitationAlreadyAcceptedError,
    InvitationEmailMismatchError,
    InvitationExpiredError,
    InvitationNotFoundError,
    InvitationRevokedError,
    MemberAlreadyExistsError,
)
from recon_api.modules.businesses.domain.invitations import (
    effective_invitation_status,
    generate_invitation_token,
    hash_invitation_token,
    mask_invitation_email,
)
from recon_api.modules.businesses.infrastructure.models import (
    BusinessInvitationRecord,
    BusinessRecord,
    MembershipRecord,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser, normalize_email
from recon_api.modules.identity_access.infrastructure.models import UserRecord

DEFAULT_INVITATION_LIFETIME = timedelta(days=7)


def _invitation_json(
    record: BusinessInvitationRecord,
    *,
    token: str | None = None,
) -> dict[str, Any]:
    status = effective_invitation_status(
        status=record.status,
        expires_at=record.expires_at,
        now=datetime.now(UTC),
    )
    result: dict[str, Any] = {
        "id": record.id,
        "business_id": record.business_id,
        "email": record.email,
        "role": record.role,
        "status": status,
        "expires_at": record.expires_at,
        "accepted_at": record.accepted_at,
        "revoked_at": record.revoked_at,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }
    if token is not None:
        result["token"] = token
    return result


def _invitation_preview_json(
    record: BusinessInvitationRecord, *, business_name: str
) -> dict[str, Any]:
    """Project public, unauthenticated invitation metadata without the full email."""
    status = effective_invitation_status(
        status=record.status,
        expires_at=record.expires_at,
        now=datetime.now(UTC),
    )
    return {
        "id": record.id,
        "business_id": record.business_id,
        "business_name": business_name,
        "role": record.role,
        "status": status,
        "expires_at": record.expires_at,
        "masked_email": mask_invitation_email(record.email),
    }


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


async def _materialize_expiry(
    session: AsyncSession,
    record: BusinessInvitationRecord,
    *,
    now: datetime,
    request_id: str,
) -> bool:
    if record.status is not InvitationStatus.PENDING or record.expires_at > now:
        return False
    before: dict[str, object] = {
        "role": record.role.value,
        "status": record.status.value,
    }
    record.status = InvitationStatus.EXPIRED
    record.updated_at = now
    record_team_event(
        session,
        business_id=record.business_id,
        actor_user_id=None,
        entity_type="BusinessInvitation",
        entity_id=record.id,
        action="INVITATION_EXPIRED",
        event_type="business.invitation.expired",
        occurred_at=now,
        request_id=request_id,
        before=before,
        after={"role": record.role.value, "status": InvitationStatus.EXPIRED.value},
    )
    await session.flush()
    return True


class CreateInvitation:
    """Issue one invitation and return its raw token exactly once."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        email: str,
        role: BusinessRole,
        request_id: str,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            lock_key = f"team-invitation:{business_id}:{email}"
            await session.execute(
                text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
                {"lock_key": lock_key},
            )

            member_id = await session.scalar(
                select(MembershipRecord.id)
                .join(UserRecord, UserRecord.id == MembershipRecord.user_id)
                .where(
                    MembershipRecord.business_id == business_id,
                    UserRecord.email == email,
                )
            )
            if member_id is not None:
                raise MemberAlreadyExistsError

            existing = await session.scalar(
                select(BusinessInvitationRecord)
                .where(
                    BusinessInvitationRecord.business_id == business_id,
                    BusinessInvitationRecord.email == email,
                    BusinessInvitationRecord.status == InvitationStatus.PENDING,
                )
                .with_for_update()
            )
            if existing is not None and not await _materialize_expiry(
                session,
                existing,
                now=now,
                request_id=request_id,
            ):
                raise DuplicateInvitationError

            raw_token = generate_invitation_token()
            invitation = BusinessInvitationRecord(
                id=uuid4(),
                business_id=business_id,
                email=email,
                role=role,
                status=InvitationStatus.PENDING,
                token_hash=hash_invitation_token(raw_token),
                invited_by_user_id=actor_user_id,
                expires_at=now + DEFAULT_INVITATION_LIFETIME,
                created_at=now,
                updated_at=now,
            )
            session.add(invitation)
            record_team_event(
                session,
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="BusinessInvitation",
                entity_id=invitation.id,
                action="INVITATION_CREATED",
                event_type="business.invitation.created",
                occurred_at=now,
                request_id=request_id,
                before=None,
                after={"role": role.value, "status": InvitationStatus.PENDING.value},
            )
            await session.flush()
            return _invitation_json(invitation, token=raw_token)


class ListInvitations:
    """List tenant-scoped invitations, materializing elapsed expiry states."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(self, *, business_id: UUID, request_id: str) -> Sequence[dict[str, Any]]:
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            records = (
                await session.scalars(
                    select(BusinessInvitationRecord)
                    .where(BusinessInvitationRecord.business_id == business_id)
                    .order_by(
                        BusinessInvitationRecord.created_at.desc(),
                        BusinessInvitationRecord.id,
                    )
                    .with_for_update()
                )
            ).all()
            for record in records:
                await _materialize_expiry(session, record, now=now, request_id=request_id)
            return [_invitation_json(record) for record in records]


class PreviewInvitation:
    """Resolve public invitation metadata solely through possession of the raw token."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(self, *, token: str, request_id: str) -> dict[str, Any]:
        expired = False
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            row = (
                await session.execute(
                    select(BusinessInvitationRecord, BusinessRecord.name)
                    .join(BusinessRecord, BusinessRecord.id == BusinessInvitationRecord.business_id)
                    .where(BusinessInvitationRecord.token_hash == hash_invitation_token(token))
                    .with_for_update()
                )
            ).one_or_none()
            if row is None:
                raise InvitationNotFoundError
            invitation, business_name = row
            expired = await _materialize_expiry(
                session,
                invitation,
                now=now,
                request_id=request_id,
            )
            if invitation.status is InvitationStatus.REVOKED:
                raise InvitationRevokedError
            if not expired:
                return _invitation_preview_json(invitation, business_name=business_name)
        raise InvitationExpiredError


class RevokeInvitation:
    """Revoke a pending tenant-scoped invitation without deleting it."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        *,
        business_id: UUID,
        invitation_id: UUID,
        actor_user_id: UUID,
        request_id: str,
    ) -> dict[str, Any]:
        expired = False
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            invitation = await session.scalar(
                select(BusinessInvitationRecord)
                .where(
                    BusinessInvitationRecord.id == invitation_id,
                    BusinessInvitationRecord.business_id == business_id,
                )
                .with_for_update()
            )
            if invitation is None:
                raise InvitationNotFoundError
            expired = await _materialize_expiry(
                session,
                invitation,
                now=now,
                request_id=request_id,
            )
            if invitation.status is InvitationStatus.EXPIRED:
                expired = True
            if not expired:
                if invitation.status is InvitationStatus.REVOKED:
                    return _invitation_json(invitation)
                if invitation.status is InvitationStatus.ACCEPTED:
                    raise InvitationAlreadyAcceptedError
                before: dict[str, object] = {
                    "role": invitation.role.value,
                    "status": invitation.status.value,
                }
                invitation.status = InvitationStatus.REVOKED
                invitation.revoked_at = now
                invitation.updated_at = now
                record_team_event(
                    session,
                    business_id=business_id,
                    actor_user_id=actor_user_id,
                    entity_type="BusinessInvitation",
                    entity_id=invitation.id,
                    action="INVITATION_REVOKED",
                    event_type="business.invitation.revoked",
                    occurred_at=now,
                    request_id=request_id,
                    before=before,
                    after={
                        "role": invitation.role.value,
                        "status": InvitationStatus.REVOKED.value,
                    },
                )
                await session.flush()
                return _invitation_json(invitation)
        if expired:
            raise InvitationExpiredError
        raise AssertionError("unreachable invitation revoke state")


class AcceptInvitation:
    """Atomically consume a token and create one ACTIVE membership."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(
        self,
        *,
        token: str,
        current_user: CurrentUser,
        request_id: str,
    ) -> dict[str, Any]:
        if current_user.email is None:
            raise AuthenticatedEmailRequiredError
        authenticated_email = normalize_email(current_user.email)
        expired = False
        now = datetime.now(UTC)
        async with self._database.transaction() as session:
            invitation = await session.scalar(
                select(BusinessInvitationRecord)
                .where(BusinessInvitationRecord.token_hash == hash_invitation_token(token))
                .with_for_update()
            )
            if invitation is None:
                raise InvitationNotFoundError
            expired = await _materialize_expiry(
                session,
                invitation,
                now=now,
                request_id=request_id,
            )
            if invitation.status is InvitationStatus.EXPIRED:
                expired = True
            if expired:
                pass
            elif invitation.status is InvitationStatus.REVOKED:
                raise InvitationRevokedError
            elif invitation.status is InvitationStatus.ACCEPTED:
                if invitation.accepted_by_user_id != current_user.id:
                    raise InvitationAlreadyAcceptedError
                if authenticated_email != invitation.email:
                    raise InvitationEmailMismatchError
                replay_row = (
                    await session.execute(
                        select(MembershipRecord, UserRecord)
                        .join(UserRecord, UserRecord.id == MembershipRecord.user_id)
                        .where(
                            MembershipRecord.business_id == invitation.business_id,
                            MembershipRecord.user_id == current_user.id,
                        )
                    )
                ).one_or_none()
                if replay_row is None:
                    raise InvitationAlreadyAcceptedError
                membership, user = replay_row
                return _member_json(membership, user)
            else:
                if authenticated_email != invitation.email:
                    raise InvitationEmailMismatchError
                existing = await session.scalar(
                    select(MembershipRecord).where(
                        MembershipRecord.business_id == invitation.business_id,
                        MembershipRecord.user_id == current_user.id,
                    )
                )
                if existing is not None:
                    raise MemberAlreadyExistsError

                user = await session.get(UserRecord, current_user.id)
                if user is None:
                    user = UserRecord(id=current_user.id, email=authenticated_email)
                    session.add(user)
                    await session.flush()
                else:
                    user.email = authenticated_email
                membership = MembershipRecord(
                    id=uuid4(),
                    business_id=invitation.business_id,
                    user_id=current_user.id,
                    role=invitation.role,
                    status=MembershipStatus.ACTIVE,
                    created_at=now,
                    updated_at=now,
                )
                session.add(membership)
                invitation.status = InvitationStatus.ACCEPTED
                invitation.accepted_by_user_id = current_user.id
                invitation.accepted_at = now
                invitation.updated_at = now
                record_team_event(
                    session,
                    business_id=invitation.business_id,
                    actor_user_id=current_user.id,
                    entity_type="BusinessInvitation",
                    entity_id=invitation.id,
                    action="INVITATION_ACCEPTED",
                    event_type="business.invitation.accepted",
                    occurred_at=now,
                    request_id=request_id,
                    before={
                        "role": invitation.role.value,
                        "status": InvitationStatus.PENDING.value,
                    },
                    after={
                        "membership_id": str(membership.id),
                        "role": invitation.role.value,
                        "status": InvitationStatus.ACCEPTED.value,
                    },
                )
                await session.flush()
                return _member_json(membership, user)
        if expired:
            raise InvitationExpiredError
        raise AssertionError("unreachable invitation acceptance state")
