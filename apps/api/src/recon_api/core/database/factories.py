"""Factories for SQLAlchemy async persistence resources."""

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from recon_api.core.config.settings import Settings


def create_database_engine(settings: Settings) -> AsyncEngine:
    """Build the lazy async engine with the configured bounded connection pool."""
    return create_async_engine(
        str(settings.database_url),
        connect_args={"timeout": settings.database_connect_timeout_seconds},
        max_overflow=settings.database_max_overflow,
        pool_pre_ping=True,
        pool_recycle=settings.database_pool_recycle_seconds,
        pool_size=settings.database_pool_size,
        pool_timeout=settings.database_pool_timeout_seconds,
    )


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    """Build sessions that stay usable after commit but cannot reopen after close."""
    return async_sessionmaker(
        bind=engine,
        autoflush=False,
        close_resets_only=False,
        expire_on_commit=False,
    )
