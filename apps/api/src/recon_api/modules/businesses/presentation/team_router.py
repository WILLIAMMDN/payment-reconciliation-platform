"""HTTP adapters for OWNER-managed team and bearer invitation flows."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, status

from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.core.logging.request_id import get_request_id
from recon_api.modules.businesses.application.invitations import (
    AcceptInvitation,
    CreateInvitation,
    ListInvitations,
    PreviewInvitation,
    RevokeInvitation,
)
from recon_api.modules.businesses.application.memberships import ChangeMember, ListMembers
from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.permissions import Permission
from recon_api.modules.businesses.presentation.dependencies import require_permission
from recon_api.modules.businesses.presentation.team_schemas import (
    InvitationCreateRequest,
    InvitationCreateResponse,
    InvitationPreviewResponse,
    InvitationResponse,
    MemberChangeRequest,
    MemberResponse,
)
from recon_api.modules.identity_access.domain.entities import CurrentUser
from recon_api.modules.identity_access.presentation.dependencies import get_current_user

team_router = APIRouter(prefix="/team", tags=["team"])
invitations_router = APIRouter(prefix="/invitations", tags=["invitations"])

ManageMembersContext = Annotated[
    BusinessContext,
    Depends(require_permission(Permission.MANAGE_MEMBERS)),
]


@team_router.post(
    "/invitations",
    response_model=InvitationCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a business invitation",
)
async def create_invitation(
    payload: InvitationCreateRequest,
    context: ManageMembersContext,
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    return await CreateInvitation(database).execute(
        business_id=context.current_business.id,
        actor_user_id=context.current_user.id,
        email=payload.email,
        role=payload.role,
        request_id=get_request_id(),
    )


@team_router.get(
    "/invitations",
    response_model=list[InvitationResponse],
    summary="List business invitations",
)
async def list_invitations(
    context: ManageMembersContext,
    database: Annotated[Database, Depends(get_database)],
) -> list[dict[str, object]]:
    records = await ListInvitations(database).execute(
        business_id=context.current_business.id,
        request_id=get_request_id(),
    )
    return list(records)


@team_router.post(
    "/invitations/{invitation_id}/revoke",
    response_model=InvitationResponse,
    summary="Revoke a pending business invitation",
)
async def revoke_invitation(
    invitation_id: UUID,
    context: ManageMembersContext,
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    return await RevokeInvitation(database).execute(
        business_id=context.current_business.id,
        invitation_id=invitation_id,
        actor_user_id=context.current_user.id,
        request_id=get_request_id(),
    )


@team_router.get(
    "/members",
    response_model=list[MemberResponse],
    summary="List business members",
)
async def list_members(
    context: ManageMembersContext,
    database: Annotated[Database, Depends(get_database)],
) -> list[dict[str, object]]:
    records = await ListMembers(database).execute(business_id=context.current_business.id)
    return list(records)


@team_router.patch(
    "/members/{membership_id}",
    response_model=MemberResponse,
    summary="Change a non-OWNER member role or status",
)
async def change_member(
    payload: MemberChangeRequest,
    membership_id: UUID,
    context: ManageMembersContext,
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    return await ChangeMember(database).execute(
        business_id=context.current_business.id,
        membership_id=membership_id,
        actor_user_id=context.current_user.id,
        role=payload.role,
        status=payload.status,
        request_id=get_request_id(),
    )


@invitations_router.get(
    "/{token}",
    response_model=InvitationPreviewResponse,
    summary="Preview an invitation using its bearer token",
)
async def preview_invitation(
    token: Annotated[str, Path(min_length=32, max_length=256)],
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    return await PreviewInvitation(database).execute(token=token, request_id=get_request_id())


@invitations_router.post(
    "/{token}/accept",
    response_model=MemberResponse,
    summary="Accept an invitation as the authenticated matching email",
)
async def accept_invitation(
    token: Annotated[str, Path(min_length=32, max_length=256)],
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    database: Annotated[Database, Depends(get_database)],
) -> dict[str, object]:
    return await AcceptInvitation(database).execute(
        token=token,
        current_user=current_user,
        request_id=get_request_id(),
    )
