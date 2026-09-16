"""Strict HTTP schemas for business bootstrap and active context."""

from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from recon_api.modules.businesses.domain.entities import BusinessContext
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
)
from recon_api.modules.businesses.domain.permissions import AuthorizationPolicy, Permission


class BusinessCreateRequest(BaseModel):
    """Validated onboarding payload for a new business."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=200)
    operating_mode: BusinessOperatingMode
    workflow_mode: BusinessWorkflowMode = BusinessWorkflowMode.FULL
    currency: Literal["PEN"]
    timezone: str = Field(min_length=1, max_length=64)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Business name cannot be blank.")
        return normalized

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Timezone must be a valid IANA timezone identifier.") from exc
        return value


class BusinessCreateResponse(BaseModel):
    """Created business plus the authenticated owner's membership role."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    name: str
    currency: str
    timezone: str
    operating_mode: BusinessOperatingMode
    workflow_mode: BusinessWorkflowMode
    role: BusinessRole
    created_at: datetime
    updated_at: datetime


class BusinessUpdateRequest(BaseModel):
    """Safe mutable Business administration fields; currency is intentionally absent."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    operating_mode: BusinessOperatingMode | None = None
    workflow_mode: BusinessWorkflowMode | None = None

    @field_validator("name")
    @classmethod
    def normalize_optional_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise ValueError("Business name cannot be blank.")
        return normalized

    @field_validator("timezone")
    @classmethod
    def validate_optional_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Timezone must be a valid IANA timezone identifier.") from exc
        return value

    @model_validator(mode="after")
    def require_change(self) -> "BusinessUpdateRequest":
        if (
            self.name is None
            and self.timezone is None
            and self.operating_mode is None
            and self.workflow_mode is None
        ):
            raise ValueError("At least one mutable business field is required.")
        return self


class UserBusinessResponse(BaseModel):
    """One business available to the authenticated user after login."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    name: str
    currency: str
    timezone: str
    operating_mode: BusinessOperatingMode
    workflow_mode: BusinessWorkflowMode
    role: BusinessRole

    @classmethod
    def from_context(cls, context: BusinessContext) -> "UserBusinessResponse":
        business = context.current_business
        return cls(
            id=business.id,
            name=business.name,
            currency=business.currency,
            timezone=business.timezone,
            operating_mode=business.operating_mode,
            workflow_mode=business.workflow_mode,
            role=context.membership.role,
        )


class CurrentBusinessResponse(BaseModel):
    """Validated active business, membership role, and effective capabilities."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: UUID
    name: str
    currency: str
    timezone: str
    operating_mode: BusinessOperatingMode
    workflow_mode: BusinessWorkflowMode
    role: BusinessRole
    permissions: list[Permission] = Field(
        description=(
            "Effective role and workflow capabilities for the active membership. Conditional "
            "capabilities remain subject to domain invariants for the concrete resource and "
            "operation."
        )
    )
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_context(cls, context: BusinessContext) -> "CurrentBusinessResponse":
        business = context.current_business
        return cls(
            id=business.id,
            name=business.name,
            currency=business.currency,
            timezone=business.timezone,
            operating_mode=business.operating_mode,
            workflow_mode=business.workflow_mode,
            role=context.membership.role,
            permissions=list(
                AuthorizationPolicy.permissions_for(
                    context.membership.role,
                    business.workflow_mode,
                )
            ),
            created_at=business.created_at,
            updated_at=business.updated_at,
        )
