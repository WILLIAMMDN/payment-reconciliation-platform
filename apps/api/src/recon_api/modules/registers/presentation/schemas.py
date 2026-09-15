"""HTTP presentation schemas for register endpoints."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus


class RegisterCreate(BaseModel):
    """Payload for creating a register."""

    model_config = ConfigDict(extra="forbid")

    branch_id: UUID
    name: str = Field(..., min_length=1, max_length=200)
    code: str = Field(..., min_length=1, max_length=50)


class RegisterUpdate(BaseModel):
    """Mutable Register labels; branch ownership is intentionally immutable."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    code: str | None = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def require_change(self) -> "RegisterUpdate":
        if not self.model_fields_set:
            raise ValueError("At least one mutable register field is required.")
        return self


class RegisterRead(BaseModel):
    """Public representation of a cash register."""

    model_config = ConfigDict(from_attributes=True, frozen=True)

    id: UUID
    business_id: UUID
    branch_id: UUID
    name: str
    code: str
    status: RegisterStatus
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_domain(cls, register: Register) -> "RegisterRead":
        return cls(
            id=register.id,
            business_id=register.business_id,
            branch_id=register.branch_id,
            name=register.name,
            code=register.code,
            status=register.status,
            created_at=register.created_at,
            updated_at=register.updated_at,
        )
