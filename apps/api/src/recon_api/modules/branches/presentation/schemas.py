"""HTTP presentation schemas for branch endpoints."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus


class BranchCreate(BaseModel):
    """Payload for creating a branch."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=200)
    address_text: str | None = Field(default=None, max_length=500)


class BranchUpdate(BaseModel):
    """Mutable descriptive fields for a Branch."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    address_text: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def require_change(self) -> "BranchUpdate":
        if not self.model_fields_set:
            raise ValueError("At least one mutable branch field is required.")
        return self


class BranchRead(BaseModel):
    """Public representation of an operational branch."""

    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    business_id: UUID
    name: str
    address_text: str | None
    status: BranchStatus
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, branch: Branch) -> "BranchRead":
        return cls(
            id=branch.id,
            business_id=branch.business_id,
            name=branch.name,
            address_text=branch.address_text,
            status=branch.status,
            created_at=branch.created_at,
            updated_at=branch.updated_at,
        )
