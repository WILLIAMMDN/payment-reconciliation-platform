"""HTTP and PostgreSQL coverage for the complete team membership lifecycle."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import DBAPIError

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.businesses.domain.enums import (
    BusinessRole,
    InvitationStatus,
    MembershipStatus,
)
from recon_api.modules.businesses.domain.invitations import hash_invitation_token
from recon_api.modules.businesses.infrastructure.models import (
    BusinessInvitationRecord,
    BusinessRecord,
    MembershipRecord,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


def _app_using_database(database: Database) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def use_database() -> Database:
        return database

    app.dependency_overrides[get_database] = use_database
    return app


def _headers(*, user_id: UUID, business_id: UUID, email: str | None = None) -> dict[str, str]:
    headers = {
        "X-Development-User-Id": str(user_id),
        "X-Business-Id": str(business_id),
    }
    if email is not None:
        headers["X-Development-User-Email"] = email
    return headers


async def _seed_business(
    database: Database,
    *,
    member_roles: tuple[BusinessRole, ...] = (),
) -> tuple[UUID, UUID, UUID, list[tuple[UUID, UUID, str]]]:
    suffix = uuid4().hex
    async with database.transaction() as session:
        business = BusinessRecord(name=f"Team {suffix[:8]}")
        owner = UserRecord(email=f"owner-{suffix}@example.com")
        session.add_all([business, owner])
        await session.flush()
        owner_membership = MembershipRecord(
            business_id=business.id,
            user_id=owner.id,
            role=BusinessRole.OWNER,
            status=MembershipStatus.ACTIVE,
        )
        session.add(owner_membership)
        members: list[tuple[UUID, UUID, str]] = []
        for index, role in enumerate(member_roles):
            email = f"member-{index}-{suffix}@example.com"
            user = UserRecord(email=email)
            session.add(user)
            await session.flush()
            membership = MembershipRecord(
                business_id=business.id,
                user_id=user.id,
                role=role,
                status=MembershipStatus.ACTIVE,
            )
            session.add(membership)
            await session.flush()
            members.append((user.id, membership.id, email))
        await session.flush()
        return business.id, owner.id, owner_membership.id, members


async def _request(
    app: FastAPI,
    method: str,
    path: str,
    *,
    headers: dict[str, str] | None = None,
    json: dict[str, object] | None = None,
) -> Response:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        return await client.request(method, path, headers=headers, json=json)


async def _create_invitation(
    app: FastAPI,
    *,
    owner_id: UUID,
    business_id: UUID,
    email: str,
    role: BusinessRole = BusinessRole.WORKER,
) -> Response:
    return await _request(
        app,
        "POST",
        "/api/v1/team/invitations",
        headers=_headers(user_id=owner_id, business_id=business_id),
        json={"email": email, "role": role.value},
    )


async def test_owner_invites_lists_previews_and_acceptance_is_retry_safe(
    database: Database,
) -> None:
    business_id, owner_id, _, _ = await _seed_business(database)
    invitee_id = uuid4()
    async with database.transaction() as session:
        session.add(UserRecord(id=invitee_id))
    app = _app_using_database(database)
    invited_email = f"invitee-{uuid4().hex}@example.com"

    created = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=f"  {invited_email.upper()}  ",
        role=BusinessRole.ADMIN,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    token = body["token"]
    invitation_id = UUID(body["id"])
    assert body["email"] == invited_email
    assert body["status"] == InvitationStatus.PENDING.value
    expires_at = datetime.fromisoformat(body["expires_at"])
    assert timedelta(days=6, hours=23) < expires_at - datetime.now(UTC) <= timedelta(days=7)

    listed = await _request(
        app,
        "GET",
        "/api/v1/team/invitations",
        headers=_headers(user_id=owner_id, business_id=business_id),
    )
    assert listed.status_code == 200
    assert listed.json()[0]["id"] == str(invitation_id)
    assert "token" not in listed.json()[0]

    preview = await _request(app, "GET", f"/api/v1/invitations/{token}")
    assert preview.status_code == 200
    preview_body = preview.json()
    assert preview_body["business_id"] == str(business_id)
    assert preview_body["business_name"]
    local, _, domain = invited_email.partition("@")
    assert preview_body["masked_email"] == f"{local[0]}***{local[-1]}@{domain}"
    assert "email" not in preview_body
    assert "token" not in preview_body

    acceptance_headers = _headers(
        user_id=invitee_id,
        business_id=business_id,
        email=f" {invited_email.upper()} ",
    )
    accepted = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{token}/accept",
        headers=acceptance_headers,
    )
    replay = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{token}/accept",
        headers=acceptance_headers,
    )
    assert accepted.status_code == 200, accepted.text
    assert replay.status_code == 200, replay.text
    assert replay.json() == accepted.json()
    assert accepted.json()["business_id"] == str(business_id)
    assert accepted.json()["role"] == BusinessRole.ADMIN.value
    assert accepted.json()["status"] == MembershipStatus.ACTIVE.value

    members = await _request(
        app,
        "GET",
        "/api/v1/team/members",
        headers=_headers(user_id=owner_id, business_id=business_id),
    )
    assert members.status_code == 200
    assert {member["role"] for member in members.json()} == {"OWNER", "ADMIN"}

    async with database.transaction() as session:
        invitation = await session.get(BusinessInvitationRecord, invitation_id)
        membership_count = await session.scalar(
            select(func.count())
            .select_from(MembershipRecord)
            .where(
                MembershipRecord.business_id == business_id,
                MembershipRecord.user_id == invitee_id,
            )
        )
        audit_events = (
            await session.scalars(
                select(AuditEventRecord).where(AuditEventRecord.business_id == business_id)
            )
        ).all()
        outbox_events = (
            await session.scalars(
                select(OutboxEventRecord).where(OutboxEventRecord.business_id == business_id)
            )
        ).all()
        assert invitation is not None
        assert invitation.status is InvitationStatus.ACCEPTED
        assert invitation.token_hash == hash_invitation_token(token)
        assert invitation.token_hash != token
        assert membership_count == 1
        assert {event.action for event in audit_events} >= {
            "INVITATION_CREATED",
            "INVITATION_ACCEPTED",
        }
        assert {event.event_type for event in outbox_events} >= {
            "business.invitation.created",
            "business.invitation.accepted",
        }
        assert all(token not in str(event.after_json) for event in audit_events)
        assert all(token not in str(event.payload) for event in outbox_events)

    await app.state.database.dispose()


@pytest.mark.parametrize("role", [BusinessRole.ADMIN, BusinessRole.WORKER])
async def test_admin_and_worker_are_denied_all_team_management(
    database: Database,
    role: BusinessRole,
) -> None:
    business_id, _, _, members = await _seed_business(database, member_roles=(role,))
    user_id, membership_id, _ = members[0]
    app = _app_using_database(database)
    headers = _headers(user_id=user_id, business_id=business_id)
    requests: list[tuple[str, str, dict[str, object] | None]] = [
        (
            "POST",
            "/api/v1/team/invitations",
            {"email": f"denied-{uuid4().hex}@example.com", "role": "WORKER"},
        ),
        ("GET", "/api/v1/team/invitations", None),
        ("POST", f"/api/v1/team/invitations/{uuid4()}/revoke", None),
        ("GET", "/api/v1/team/members", None),
        ("PATCH", f"/api/v1/team/members/{membership_id}", {"role": "ADMIN"}),
    ]

    for method, path, payload in requests:
        response = await _request(app, method, path, headers=headers, json=payload)
        assert response.status_code == 403
        assert response.json()["application_code"] == "permission_denied"

    await app.state.database.dispose()


async def test_duplicate_owner_role_and_wrong_email_are_rejected(database: Database) -> None:
    business_id, owner_id, _, _ = await _seed_business(database)
    app = _app_using_database(database)
    email = f"duplicate-{uuid4().hex}@example.com"
    first = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=email,
    )
    duplicate = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=email.upper(),
    )
    owner_invite = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=f"owner-role-{uuid4().hex}@example.com",
        role=BusinessRole.OWNER,
    )
    wrong_user_id = uuid4()
    async with database.transaction() as session:
        session.add(UserRecord(id=wrong_user_id, email=f"wrong-{uuid4().hex}@example.com"))
    wrong_email = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{first.json()['token']}/accept",
        headers=_headers(
            user_id=wrong_user_id,
            business_id=business_id,
            email="wrong-person@example.com",
        ),
    )

    assert first.status_code == 201
    assert duplicate.status_code == 409
    assert duplicate.json()["application_code"] == "duplicate_invitation"
    assert owner_invite.status_code == 422
    assert wrong_email.status_code == 403
    assert wrong_email.json()["application_code"] == "invitation_email_mismatch"
    await app.state.database.dispose()


async def test_expired_revoked_and_already_accepted_tokens_have_stable_states(
    database: Database,
) -> None:
    business_id, owner_id, _, _ = await _seed_business(database)
    app = _app_using_database(database)

    expired_token = f"expired-{uuid4().hex}-{uuid4().hex}"
    expired_email = f"expired-{uuid4().hex}@example.com"
    now = datetime.now(UTC)
    async with database.transaction() as session:
        session.add(
            BusinessInvitationRecord(
                business_id=business_id,
                email=expired_email,
                role=BusinessRole.WORKER,
                status=InvitationStatus.PENDING,
                token_hash=hash_invitation_token(expired_token),
                invited_by_user_id=owner_id,
                created_at=now - timedelta(days=8),
                updated_at=now - timedelta(days=8),
                expires_at=now - timedelta(days=1),
            )
        )
    expired_preview = await _request(app, "GET", f"/api/v1/invitations/{expired_token}")
    expired_accept = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{expired_token}/accept",
        headers=_headers(user_id=uuid4(), business_id=business_id, email=expired_email),
    )
    assert expired_preview.status_code == 410
    assert expired_preview.json()["application_code"] == "invitation_expired"
    assert expired_accept.status_code == 410
    assert expired_accept.json()["application_code"] == "invitation_expired"

    revoked_email = f"revoked-{uuid4().hex}@example.com"
    revoked_created = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=revoked_email,
    )
    revoked_token = revoked_created.json()["token"]
    revoked = await _request(
        app,
        "POST",
        f"/api/v1/team/invitations/{revoked_created.json()['id']}/revoke",
        headers=_headers(user_id=owner_id, business_id=business_id),
    )
    revoked_accept = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{revoked_token}/accept",
        headers=_headers(user_id=uuid4(), business_id=business_id, email=revoked_email),
    )
    revoked_preview = await _request(app, "GET", f"/api/v1/invitations/{revoked_token}")
    assert revoked.status_code == 200
    assert revoked.json()["status"] == InvitationStatus.REVOKED.value
    assert revoked_preview.status_code == 410
    assert revoked_preview.json()["application_code"] == "invitation_revoked"
    assert revoked_accept.status_code == 410
    assert revoked_accept.json()["application_code"] == "invitation_revoked"

    accepted_email = f"accepted-{uuid4().hex}@example.com"
    accepted_user_id = uuid4()
    other_user_id = uuid4()
    async with database.transaction() as session:
        session.add_all([UserRecord(id=accepted_user_id), UserRecord(id=other_user_id)])
    accepted_created = await _create_invitation(
        app,
        owner_id=owner_id,
        business_id=business_id,
        email=accepted_email,
    )
    accepted_token = accepted_created.json()["token"]
    first_acceptance = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{accepted_token}/accept",
        headers=_headers(user_id=accepted_user_id, business_id=business_id, email=accepted_email),
    )
    other_acceptance = await _request(
        app,
        "POST",
        f"/api/v1/invitations/{accepted_token}/accept",
        headers=_headers(
            user_id=other_user_id,
            business_id=business_id,
            email=f"other-{uuid4().hex}@example.com",
        ),
    )
    assert first_acceptance.status_code == 200
    assert other_acceptance.status_code == 409
    assert other_acceptance.json()["application_code"] == "invitation_already_accepted"
    await app.state.database.dispose()


async def test_member_changes_inactive_denial_owner_protection_and_no_delete(
    database: Database,
) -> None:
    business_id, owner_id, owner_membership_id, members = await _seed_business(
        database,
        member_roles=(BusinessRole.WORKER,),
    )
    worker_id, worker_membership_id, worker_email = members[0]
    app = _app_using_database(database)
    owner_headers = _headers(user_id=owner_id, business_id=business_id)

    promoted = await _request(
        app,
        "PATCH",
        f"/api/v1/team/members/{worker_membership_id}",
        headers=owner_headers,
        json={"role": "ADMIN"},
    )
    deactivated = await _request(
        app,
        "PATCH",
        f"/api/v1/team/members/{worker_membership_id}",
        headers=owner_headers,
        json={"status": "INACTIVE"},
    )
    listed_while_inactive = await _request(
        app,
        "GET",
        "/api/v1/team/members",
        headers=owner_headers,
    )
    denied = await _request(
        app,
        "GET",
        "/api/v1/businesses/current",
        headers=_headers(user_id=worker_id, business_id=business_id, email=worker_email),
    )
    reactivated = await _request(
        app,
        "PATCH",
        f"/api/v1/team/members/{worker_membership_id}",
        headers=owner_headers,
        json={"role": "WORKER", "status": "ACTIVE"},
    )
    owner_change = await _request(
        app,
        "PATCH",
        f"/api/v1/team/members/{owner_membership_id}",
        headers=owner_headers,
        json={"status": "INACTIVE"},
    )

    assert promoted.status_code == 200
    assert promoted.json()["role"] == BusinessRole.ADMIN.value
    assert deactivated.status_code == 200
    assert deactivated.json()["status"] == MembershipStatus.INACTIVE.value
    assert listed_while_inactive.status_code == 200
    inactive_member = next(
        member
        for member in listed_while_inactive.json()
        if member["id"] == str(worker_membership_id)
    )
    assert inactive_member["status"] == MembershipStatus.INACTIVE.value
    assert denied.status_code == 403
    assert denied.json()["application_code"] == "business_access_denied"
    assert reactivated.status_code == 200
    assert reactivated.json()["role"] == BusinessRole.WORKER.value
    assert reactivated.json()["status"] == MembershipStatus.ACTIVE.value
    assert owner_change.status_code == 409
    assert owner_change.json()["application_code"] == "owner_membership_protected"

    async with database.transaction() as session:
        audit_count = await session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == business_id,
                AuditEventRecord.entity_id == worker_membership_id,
                AuditEventRecord.action == "MEMBERSHIP_UPDATED",
            )
        )
        outbox_count = await session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.business_id == business_id,
                OutboxEventRecord.aggregate_id == worker_membership_id,
                OutboxEventRecord.event_type == "business.membership.updated",
            )
        )
        assert audit_count == outbox_count == 3

    with pytest.raises(DBAPIError, match="OWNER memberships are protected"):
        async with database.transaction() as session:
            await session.execute(
                update(MembershipRecord)
                .where(MembershipRecord.id == owner_membership_id)
                .values(status=MembershipStatus.INACTIVE)
            )

    with pytest.raises(DBAPIError, match="memberships cannot be physically deleted"):
        async with database.transaction() as session:
            await session.execute(
                delete(MembershipRecord).where(MembershipRecord.id == worker_membership_id)
            )
    await app.state.database.dispose()


async def test_cross_tenant_invitation_and_member_ids_return_404(database: Database) -> None:
    business_a, owner_a, _, _ = await _seed_business(database)
    business_b, owner_b, _, members_b = await _seed_business(
        database,
        member_roles=(BusinessRole.WORKER,),
    )
    _, membership_b, _ = members_b[0]
    app = _app_using_database(database)
    invitation_b = await _create_invitation(
        app,
        owner_id=owner_b,
        business_id=business_b,
        email=f"tenant-b-{uuid4().hex}@example.com",
    )
    headers_a = _headers(user_id=owner_a, business_id=business_a)

    revoke_foreign = await _request(
        app,
        "POST",
        f"/api/v1/team/invitations/{invitation_b.json()['id']}/revoke",
        headers=headers_a,
    )
    change_foreign = await _request(
        app,
        "PATCH",
        f"/api/v1/team/members/{membership_b}",
        headers=headers_a,
        json={"status": "INACTIVE"},
    )

    assert revoke_foreign.status_code == 404
    assert revoke_foreign.json()["application_code"] == "invitation_not_found"
    assert change_foreign.status_code == 404
    assert change_foreign.json()["application_code"] == "membership_not_found"
    await app.state.database.dispose()
