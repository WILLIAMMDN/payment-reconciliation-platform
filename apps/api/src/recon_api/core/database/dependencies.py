"""FastAPI adapters for database resources and transactional sessions."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.boundary import Database


def get_database(request: Request) -> Database:
    """Resolve application-owned database resources."""
    database: Database = request.app.state.database
    return database


async def get_database_session(
    database: Annotated[Database, Depends(get_database)],
) -> AsyncIterator[AsyncSession]:
    """Provide one atomic transaction for a FastAPI operation."""
    async with database.transaction() as session:
        yield session
