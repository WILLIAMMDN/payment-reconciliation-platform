"""Typed health and readiness response contracts."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Liveness response."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["alive"] = "alive"


class ReadinessResponse(BaseModel):
    """Readiness response for currently configured dependencies."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["ready"] = "ready"
