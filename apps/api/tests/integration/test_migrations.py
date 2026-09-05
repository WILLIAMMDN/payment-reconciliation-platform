"""Alembic upgrade and downgrade tests against a newly created PostgreSQL database."""

import asyncio
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

pytestmark = pytest.mark.integration

_API_ROOT = Path(__file__).parents[2]
_HEAD_REVISION = "0003_operational_context"


async def _create_database(database_url: str, database_name: str) -> None:
    admin_url = make_url(database_url).set(database="postgres")
    engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            await connection.execute(text(f'CREATE DATABASE "{database_name}"'))
    finally:
        await engine.dispose()


async def _drop_database(database_url: str, database_name: str) -> None:
    admin_url = make_url(database_url).set(database="postgres")
    engine = create_async_engine(admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            await connection.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :database_name AND pid <> pg_backend_pid()"
                ),
                {"database_name": database_name},
            )
            await connection.execute(text(f'DROP DATABASE IF EXISTS "{database_name}"'))
    finally:
        await engine.dispose()


async def _current_revision(database_url: str) -> str | None:
    engine = create_async_engine(database_url, poolclass=NullPool)
    try:
        async with engine.connect() as connection:
            revision = await connection.scalar(text("SELECT version_num FROM alembic_version"))
            return str(revision) if revision is not None else None
    finally:
        await engine.dispose()


def test_migration_upgrade_and_downgrade_from_empty_database(
    integration_database_url: str,
) -> None:
    database_name = f"recon_migration_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "head")
        assert asyncio.run(_current_revision(rendered_migration_url)) == _HEAD_REVISION

        command.downgrade(config, "base")
        assert asyncio.run(_current_revision(rendered_migration_url)) is None
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_migration_upgrades_database_foundation_to_current_head(
    integration_database_url: str,
) -> None:
    database_name = f"recon_foundation_upgrade_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "0001_database_foundation")
        assert asyncio.run(_current_revision(rendered_migration_url)) == "0001_database_foundation"

        command.upgrade(config, "head")
        assert asyncio.run(_current_revision(rendered_migration_url)) == _HEAD_REVISION
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))
