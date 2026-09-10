"""PostgreSQL connection resources owned by the worker process."""

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from recon_worker.config import WorkerSettings


class WorkerDatabase:
    """Own the worker engine and transaction factory."""

    def __init__(self, engine: AsyncEngine) -> None:
        self.engine = engine
        self.session_factory: async_sessionmaker[AsyncSession] = async_sessionmaker(
            bind=engine,
            autoflush=False,
            close_resets_only=False,
            expire_on_commit=False,
        )

    @classmethod
    def from_settings(cls, settings: WorkerSettings) -> "WorkerDatabase":
        """Create lazy PostgreSQL resources from validated settings."""
        engine = create_async_engine(
            str(settings.database_url),
            connect_args={"timeout": 10.0},
            pool_pre_ping=True,
        )
        return cls(engine)

    async def dispose(self) -> None:
        """Release pooled PostgreSQL connections."""
        await self.engine.dispose()
