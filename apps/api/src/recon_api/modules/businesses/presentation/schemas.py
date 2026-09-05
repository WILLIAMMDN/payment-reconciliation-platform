"""HTTP schemas for the current business endpoint."""

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class CurrentBusinessResponse(BaseModel):
    """Minimal current business profile."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    name: str
    currency: str
    timezone: str
    created_at: datetime
    updated_at: datetime
