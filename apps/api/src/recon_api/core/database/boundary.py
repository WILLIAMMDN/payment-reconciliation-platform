"""Concrete database resource owner and transaction boundary."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from recon_api.core.config.settings import Settings
from recon_api.core.database.factories import create_database_engine, create_session_factory


class Database:
    """Own the engine and expose one explicit request-level transaction boundary."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.session_factory: async_sessionmaker[AsyncSession] = create_session_factory(engine)

    @classmethod
    def from_settings(cls, settings: Settings) -> "Database":
        """Create database resources from application settings without connecting eagerly."""
        return cls(create_database_engine(settings))

    @asynccontextmanager
    async def transaction(self) -> AsyncIterator[AsyncSession]:
        """Commit successful work, roll back failed work, and always close the session."""
        async with self.session_factory.begin() as session:
            yield session

    async def ping(self) -> None:
        """Verify that PostgreSQL can serve a minimal query."""
        async with self.engine.connect() as connection:
            await connection.execute(text("SELECT 1"))

    async def dispose(self) -> None:
        """Release every pooled connection during application shutdown."""
        await self.engine.dispose()
