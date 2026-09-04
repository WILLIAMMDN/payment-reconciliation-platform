"""Database configuration and resource factory tests."""

from typing import Protocol, cast

from pydantic import PostgresDsn, ValidationError
from pytest import raises

from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database


class SizedPool(Protocol):
    """Pool inspection surface used by this factory test."""

    _max_overflow: int

    def size(self) -> int: ...


def test_database_resources_are_created_without_eager_connection() -> None:
    settings = Settings(
        environment=Environment.TEST,
        database_url=PostgresDsn("postgresql+asyncpg://user:password@invalid.test:5432/database"),
        database_pool_size=3,
        database_max_overflow=4,
    )

    database = Database.from_settings(settings)

    assert database.engine.url.drivername == "postgresql+asyncpg"
    pool = cast(SizedPool, database.engine.pool)
    assert pool.size() == 3
    assert pool._max_overflow == 4


def test_database_pool_configuration_rejects_unbounded_invalid_values() -> None:
    with raises(ValidationError):
        Settings(database_pool_size=0)


def test_database_url_rejects_a_synchronous_driver() -> None:
    with raises(ValidationError, match=r"postgresql\+asyncpg"):
        Settings(database_url=PostgresDsn("postgresql://user:password@localhost/database"))
