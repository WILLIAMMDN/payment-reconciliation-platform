"""Application resource lifecycle."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from recon_api.core.database.boundary import Database


@asynccontextmanager
async def application_lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Release process-owned resources on shutdown."""
    try:
        yield
    finally:
        database: Database = app.state.database
        await database.dispose()
