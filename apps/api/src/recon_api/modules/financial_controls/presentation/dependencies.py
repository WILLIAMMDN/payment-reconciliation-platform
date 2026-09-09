"""HTTP boundary dependencies for financial commands."""

from typing import Annotated

from fastapi import Header

from recon_api.modules.financial_controls.domain.errors import IdempotencyKeyRequiredError


async def require_idempotency_key(
    value: Annotated[str, Header(alias="Idempotency-Key")],
) -> str:
    """Require a non-blank opaque idempotency key without normalizing it."""
    if not value.strip():
        raise IdempotencyKeyRequiredError
    return value
