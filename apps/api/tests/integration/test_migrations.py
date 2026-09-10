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
_HEAD_REVISION = "0009_evidence_human_review"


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


def test_migration_chain_step_by_step(
    integration_database_url: str,
) -> None:
    """Validate linear sequential migrations through the FIN-001 head."""
    database_name = f"recon_chain_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    steps = [
        "0001_database_foundation",
        "0002_business_context",
        "0003_operational_context",
        "0004_shift_currency_snapshot",
        "0005_financial_cash_ledger",
        "0006_cash_close_reconciliation",
        "0007_digital_payment_evidence",
        "0008_evidence_extraction",
        "0009_evidence_human_review",
    ]

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        for step in steps:
            command.upgrade(config, step)
            assert asyncio.run(_current_revision(rendered_migration_url)) == step

        command.upgrade(config, "head")
        assert asyncio.run(_current_revision(rendered_migration_url)) == _HEAD_REVISION
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_migration_backfills_legacy_shift_currency(
    integration_database_url: str,
) -> None:
    """Verify real backfill of legacy shifts from business.currency and constraint enforcement."""
    database_name = f"recon_backfill_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        # 1. Upgrade to 0003_operational_context (legacy state before currency column)
        command.upgrade(config, "0003_operational_context")
        assert asyncio.run(_current_revision(rendered_migration_url)) == "0003_operational_context"

        # 2. Insert legacy businesses (PEN and USD), branches, registers, and shifts
        user_id = uuid4()
        biz_pen_id = uuid4()
        biz_usd_id = uuid4()
        branch_pen_id = uuid4()
        branch_usd_id = uuid4()
        reg_pen_id = uuid4()
        reg_usd_id = uuid4()
        shift_pen_id = uuid4()
        shift_usd_id = uuid4()

        async def _insert_legacy_data() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.begin() as conn:
                    # User
                    await conn.execute(
                        text("INSERT INTO users (id) VALUES (:id)"),
                        {"id": user_id},
                    )
                    # Businesses with distinct currencies
                    await conn.execute(
                        text(
                            "INSERT INTO businesses (id, name, currency) "
                            "VALUES (:id, :name, :currency)"
                        ),
                        {"id": biz_pen_id, "name": "Biz PEN", "currency": "PEN"},
                    )
                    await conn.execute(
                        text(
                            "INSERT INTO businesses (id, name, currency) "
                            "VALUES (:id, :name, :currency)"
                        ),
                        {"id": biz_usd_id, "name": "Biz USD", "currency": "USD"},
                    )
                    # Branches
                    await conn.execute(
                        text(
                            "INSERT INTO branches (id, business_id, name) "
                            "VALUES (:id, :biz_id, :name)"
                        ),
                        {"id": branch_pen_id, "biz_id": biz_pen_id, "name": "Branch PEN"},
                    )
                    await conn.execute(
                        text(
                            "INSERT INTO branches (id, business_id, name) "
                            "VALUES (:id, :biz_id, :name)"
                        ),
                        {"id": branch_usd_id, "biz_id": biz_usd_id, "name": "Branch USD"},
                    )
                    # Registers
                    await conn.execute(
                        text(
                            "INSERT INTO registers (id, business_id, branch_id, name, code) "
                            "VALUES (:id, :biz_id, :branch_id, :name, :code)"
                        ),
                        {
                            "id": reg_pen_id,
                            "biz_id": biz_pen_id,
                            "branch_id": branch_pen_id,
                            "name": "Caja PEN",
                            "code": "C-PEN",
                        },
                    )
                    await conn.execute(
                        text(
                            "INSERT INTO registers (id, business_id, branch_id, name, code) "
                            "VALUES (:id, :biz_id, :branch_id, :name, :code)"
                        ),
                        {
                            "id": reg_usd_id,
                            "biz_id": biz_usd_id,
                            "branch_id": branch_usd_id,
                            "name": "Caja USD",
                            "code": "C-USD",
                        },
                    )
                    # Legacy Shifts (no currency column)
                    await conn.execute(
                        text(
                            "INSERT INTO shifts "
                            "(id, business_id, register_id, opened_by_user_id, "
                            "opening_cash, status) "
                            "VALUES (:id, :biz_id, :reg_id, :user_id, :cash, 'OPEN')"
                        ),
                        {
                            "id": shift_pen_id,
                            "biz_id": biz_pen_id,
                            "reg_id": reg_pen_id,
                            "user_id": user_id,
                            "cash": 100.00,
                        },
                    )
                    await conn.execute(
                        text(
                            "INSERT INTO shifts "
                            "(id, business_id, register_id, opened_by_user_id, "
                            "opening_cash, status) "
                            "VALUES (:id, :biz_id, :reg_id, :user_id, :cash, 'OPEN')"
                        ),
                        {
                            "id": shift_usd_id,
                            "biz_id": biz_usd_id,
                            "reg_id": reg_usd_id,
                            "user_id": user_id,
                            "cash": 200.00,
                        },
                    )
            finally:
                await engine.dispose()

        asyncio.run(_insert_legacy_data())

        # 3. Upgrade to 0004_shift_currency_snapshot (backfill should execute)
        command.upgrade(config, "0004_shift_currency_snapshot")
        current_rev = asyncio.run(_current_revision(rendered_migration_url))
        assert current_rev == "0004_shift_currency_snapshot"

        # 4. Verify backfill results: PEN shift got PEN, USD shift got USD
        async def _verify_backfill() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    res_pen = await conn.scalar(
                        text("SELECT currency FROM shifts WHERE id = :id"),
                        {"id": shift_pen_id},
                    )
                    assert res_pen == "PEN"

                    res_usd = await conn.scalar(
                        text("SELECT currency FROM shifts WHERE id = :id"),
                        {"id": shift_usd_id},
                    )
                    assert res_usd == "USD"
            finally:
                await engine.dispose()

        asyncio.run(_verify_backfill())

        # 5. Verify downgrade removes the currency column cleanly
        command.downgrade(config, "0003_operational_context")
        assert asyncio.run(_current_revision(rendered_migration_url)) == "0003_operational_context"

        async def _verify_column_removed() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    col_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.columns "
                            "WHERE table_name = 'shifts' AND column_name = 'currency'"
                        )
                    )
                    assert col_exists == 0
            finally:
                await engine.dispose()

        asyncio.run(_verify_column_removed())
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_migration_0007_digital_payment_evidence_upgrade_and_downgrade(
    integration_database_url: str,
) -> None:
    """Verify upgrade to 0007 expands payment methods and adds payment_evidence table."""
    database_name = f"recon_migration_0007_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        # 1. Upgrade to 0006
        command.upgrade(config, "0006_cash_close_reconciliation")
        rev_0006 = asyncio.run(_current_revision(rendered_migration_url))
        assert rev_0006 == "0006_cash_close_reconciliation"

        # 2. Upgrade to 0007
        command.upgrade(config, "0007_digital_payment_evidence")
        rev_0007 = asyncio.run(_current_revision(rendered_migration_url))
        assert rev_0007 == "0007_digital_payment_evidence"

        # 3. Verify payment_evidence table and payments.duplicate_status exist
        async def _verify_upgrade() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    table_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.tables "
                            "WHERE table_name = 'payment_evidence'"
                        )
                    )
                    assert table_exists == 1

                    col_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.columns "
                            "WHERE table_name = 'payments' AND column_name = 'duplicate_status'"
                        )
                    )
                    assert col_exists == 1

                    constraint_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.table_constraints "
                            "WHERE table_name = 'payment_evidence' "
                            "AND constraint_name = 'uq_payment_evidence_business_id_storage_key'"
                        )
                    )
                    assert constraint_exists == 1

                    data_type = await conn.scalar(
                        text(
                            "SELECT data_type FROM information_schema.columns "
                            "WHERE table_name = 'payment_evidence' AND column_name = 'size_bytes'"
                        )
                    )
                    assert data_type == "bigint"
            finally:
                await engine.dispose()

        asyncio.run(_verify_upgrade())

        # 4. Downgrade to 0006
        command.downgrade(config, "0006_cash_close_reconciliation")
        rev_down = asyncio.run(_current_revision(rendered_migration_url))
        assert rev_down == "0006_cash_close_reconciliation"

        # 5. Verify payment_evidence table and duplicate_status removed
        async def _verify_downgrade() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    table_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.tables "
                            "WHERE table_name = 'payment_evidence'"
                        )
                    )
                    assert table_exists == 0

                    col_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.columns "
                            "WHERE table_name = 'payments' AND column_name = 'duplicate_status'"
                        )
                    )
                    assert col_exists == 0
            finally:
                await engine.dispose()

        asyncio.run(_verify_downgrade())
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))
