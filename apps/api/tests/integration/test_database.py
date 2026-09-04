"""PostgreSQL connection, session lifecycle, and transaction integration tests."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import InvalidRequestError

from recon_api.core.database.boundary import Database

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


async def test_database_connection(database: Database) -> None:
    await database.ping()


async def test_session_is_closed_after_transaction(database: Database) -> None:
    async with database.transaction() as session:
        await session.execute(text("SELECT 1"))

    with pytest.raises(InvalidRequestError):
        await session.execute(text("SELECT 1"))


async def test_transaction_commits(database: Database) -> None:
    async with database.transaction() as session:
        await session.execute(
            text("CREATE TEMPORARY TABLE db001_transaction_probe (value INTEGER NOT NULL)")
        )
        await session.execute(text("INSERT INTO db001_transaction_probe (value) VALUES (1)"))

    async with database.transaction() as session:
        committed_value = await session.scalar(text("SELECT value FROM db001_transaction_probe"))

    assert committed_value == 1


async def test_transaction_rolls_back(database: Database) -> None:
    async with database.transaction() as session:
        await session.execute(
            text("CREATE TEMPORARY TABLE db001_transaction_probe (value INTEGER NOT NULL)")
        )

    with pytest.raises(RuntimeError, match="force rollback"):
        async with database.transaction() as session:
            await session.execute(text("INSERT INTO db001_transaction_probe (value) VALUES (2)"))
            raise RuntimeError("force rollback")

    async with database.transaction() as session:
        persisted_values = list(
            await session.scalars(text("SELECT value FROM db001_transaction_probe ORDER BY value"))
        )

    assert persisted_values == []
