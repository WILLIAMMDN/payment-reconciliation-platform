"""Typed health and readiness response contracts."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Liveness response."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["alive"] = "alive"


class ReadinessResponse(BaseModel):
    """Readiness response for required application dependencies."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["ready", "not_ready"] = "ready"
    database: Literal["available", "unavailable"] = "available"
