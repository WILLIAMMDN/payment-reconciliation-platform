"""Stable HTTP problem response schema."""

from pydantic import BaseModel, ConfigDict


class ProblemDetail(BaseModel):
    """RFC 7807-style error representation with request correlation."""

    model_config = ConfigDict(extra="forbid")

    type: str
    title: str
    status: int
    detail: str
    instance: str
    request_id: str
    application_code: str
