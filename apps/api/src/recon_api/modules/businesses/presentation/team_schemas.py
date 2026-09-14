"""Strict HTTP contracts for invitation and membership lifecycle operations."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from recon_api.modules.businesses.domain.enums import (
    BusinessRole,
    InvitationStatus,
    MembershipStatus,
)
from recon_api.modules.businesses.domain.invitations import normalize_invitation_email


class InvitationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=320)
    role: BusinessRole

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return normalize_invitation_email(value)

    @field_validator("role")
    @classmethod
    def reject_owner_role(cls, value: BusinessRole) -> BusinessRole:
        if value is BusinessRole.OWNER:
            raise ValueError("OWNER cannot be assigned through an invitation.")
        return value


class InvitationResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    business_id: UUID
    email: str
    role: BusinessRole
    status: InvitationStatus
    expires_at: datetime
    accepted_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime
    updated_at: datetime


class InvitationCreateResponse(InvitationResponse):
    token: str = Field(
        min_length=32,
        description="One-time bearer token returned only when the invitation is created.",
    )


class InvitationPreviewResponse(BaseModel):
    """Public, unauthenticated projection that never exposes the full recipient email."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    business_id: UUID
    business_name: str
    role: BusinessRole
    status: InvitationStatus
    expires_at: datetime
    masked_email: str = Field(
        description=(
            "Recipient email with all but its first and last local-part characters masked."
        ),
    )


class MemberResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    business_id: UUID
    user_id: UUID
    email: str | None
    role: BusinessRole
    status: MembershipStatus
    created_at: datetime
    updated_at: datetime


class MemberChangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: BusinessRole | None = None
    status: MembershipStatus | None = None

    @field_validator("role")
    @classmethod
    def reject_owner_role(cls, value: BusinessRole | None) -> BusinessRole | None:
        if value is BusinessRole.OWNER:
            raise ValueError("A managed member role must be ADMIN or WORKER.")
        return value

    @model_validator(mode="after")
    def require_change(self) -> "MemberChangeRequest":
        if self.role is None and self.status is None:
            raise ValueError("At least one of role or status is required.")
        return self
