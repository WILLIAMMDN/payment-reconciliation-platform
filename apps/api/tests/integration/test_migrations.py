"""Alembic upgrade and downgrade tests against a newly created PostgreSQL database."""

import asyncio
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

pytestmark = pytest.mark.integration

_API_ROOT = Path(__file__).parents[2]
_HEAD_REVISION = "0019_review_extraction_binding"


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
        "0010_business_operating_mode",
        "0011_payment_duplicate_candidates",
        "0012_reconciliation_anomalies",
        "0013_team_membership_lifecycle",
        "0014_guard_search_path",
        "0015_business_branding",
        "0016_plan_subscriptions",
        "0017_capture_v2_payment_workflow",
        "0018_reconciliation_anomaly_resolutions",
        "0019_review_extraction_binding",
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


def test_team_migration_backfills_existing_memberships_active(
    integration_database_url: str,
) -> None:
    database_name = f"recon_team_backfill_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))
    user_id = uuid4()
    business_id = uuid4()
    membership_id = uuid4()

    async def _insert_pre_team_membership() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    text("INSERT INTO users (id) VALUES (:user_id)"), {"user_id": user_id}
                )
                await connection.execute(
                    text(
                        "INSERT INTO businesses (id, name, operating_mode) "
                        "VALUES (:business_id, 'Legacy Team', 'TEAM')"
                    ),
                    {"business_id": business_id},
                )
                await connection.execute(
                    text(
                        "INSERT INTO memberships (id, business_id, user_id, role) "
                        "VALUES (:membership_id, :business_id, :user_id, 'OWNER')"
                    ),
                    {
                        "membership_id": membership_id,
                        "business_id": business_id,
                        "user_id": user_id,
                    },
                )
        finally:
            await engine.dispose()

    async def _membership_status() -> str | None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.connect() as connection:
                result = await connection.scalar(
                    text("SELECT status FROM memberships WHERE id = :membership_id"),
                    {"membership_id": membership_id},
                )
                return str(result) if result is not None else None
        finally:
            await engine.dispose()

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "0012_reconciliation_anomalies")
        asyncio.run(_insert_pre_team_membership())
        command.upgrade(config, "0013_team_membership_lifecycle")
        assert asyncio.run(_membership_status()) == "ACTIVE"
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_capture_v2_migration_defaults_existing_businesses_to_full(
    integration_database_url: str,
) -> None:
    database_name = f"recon_capture_v2_default_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))
    business_id = uuid4()

    async def _insert_business() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    text("INSERT INTO businesses (id, name) VALUES (:id, 'Legacy Business')"),
                    {"id": business_id},
                )
        finally:
            await engine.dispose()

    async def _read_workflow_mode() -> str | None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.connect() as connection:
                value = await connection.scalar(
                    text("SELECT workflow_mode FROM businesses WHERE id = :id"),
                    {"id": business_id},
                )
                return str(value) if value is not None else None
        finally:
            await engine.dispose()

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "0016_plan_subscriptions")
        asyncio.run(_insert_business())
        command.upgrade(config, "0017_capture_v2_payment_workflow")
        assert asyncio.run(_read_workflow_mode()) == "FULL"
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_0019_repairs_legacy_review_extraction_binding(
    integration_database_url: str,
) -> None:
    database_name = f"recon_review_binding_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    async def _install_legacy_shape() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    text(
                        "ALTER TABLE payment_evidence_reviews DROP CONSTRAINT "
                        "fk_payment_evidence_reviews_extraction_evidence_business"
                    )
                )
                await connection.execute(
                    text(
                        "ALTER TABLE payment_evidence_extractions DROP CONSTRAINT "
                        "uq_payment_evidence_extractions_id_evidence_business"
                    )
                )
                await connection.execute(
                    text(
                        "ALTER TABLE payment_evidence_extractions ADD CONSTRAINT "
                        "uq_payment_evidence_extractions_id_business_id "
                        "UNIQUE (id, business_id)"
                    )
                )
                await connection.execute(
                    text(
                        "ALTER TABLE payment_evidence_reviews ADD CONSTRAINT "
                        "fk_payment_evidence_reviews_extraction_business "
                        "FOREIGN KEY (extraction_id, business_id) "
                        "REFERENCES payment_evidence_extractions (id, business_id)"
                    )
                )
        finally:
            await engine.dispose()

    async def _constraint_count(name: str) -> int:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.connect() as connection:
                value = await connection.scalar(
                    text("SELECT count(*) FROM pg_constraint WHERE conname = :name"),
                    {"name": name},
                )
                return int(value or 0)
        finally:
            await engine.dispose()

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "0018_reconciliation_anomaly_resolutions")
        asyncio.run(_install_legacy_shape())
        command.upgrade(config, "head")
        assert asyncio.run(_current_revision(rendered_migration_url)) == _HEAD_REVISION
        assert (
            asyncio.run(
                _constraint_count("fk_payment_evidence_reviews_extraction_evidence_business")
            )
            == 1
        )
        assert (
            asyncio.run(_constraint_count("uq_payment_evidence_extractions_id_evidence_business"))
            == 1
        )
        assert (
            asyncio.run(_constraint_count("fk_payment_evidence_reviews_extraction_business")) == 0
        )
        assert asyncio.run(_constraint_count("uq_payment_evidence_extractions_id_business_id")) == 0
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))


def test_migration_backfills_business_operating_mode_by_membership_count(
    integration_database_url: str,
) -> None:
    """One-member businesses become SOLO; multi-member businesses become TEAM."""
    database_name = f"recon_operating_mode_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    solo_business_id = uuid4()
    team_business_id = uuid4()
    solo_user_id = uuid4()
    team_owner_id = uuid4()
    team_worker_id = uuid4()

    async def _insert_legacy_businesses() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                await connection.execute(
                    text("INSERT INTO users (id) VALUES (:solo), (:owner), (:worker)"),
                    {
                        "solo": solo_user_id,
                        "owner": team_owner_id,
                        "worker": team_worker_id,
                    },
                )
                await connection.execute(
                    text(
                        "INSERT INTO businesses (id, name) "
                        "VALUES (:solo_id, 'Solo Legacy'), (:team_id, 'Team Legacy')"
                    ),
                    {"solo_id": solo_business_id, "team_id": team_business_id},
                )
                await connection.execute(
                    text(
                        "INSERT INTO memberships (id, business_id, user_id, role) VALUES "
                        "(:solo_membership, :solo_business, :solo_user, 'OWNER'), "
                        "(:team_owner_membership, :team_business, :team_owner, 'OWNER'), "
                        "(:team_worker_membership, :team_business, :team_worker, 'WORKER')"
                    ),
                    {
                        "solo_membership": uuid4(),
                        "solo_business": solo_business_id,
                        "solo_user": solo_user_id,
                        "team_owner_membership": uuid4(),
                        "team_business": team_business_id,
                        "team_owner": team_owner_id,
                        "team_worker_membership": uuid4(),
                        "team_worker": team_worker_id,
                    },
                )
        finally:
            await engine.dispose()

    async def _verify_upgrade() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.begin() as connection:
                rows = (
                    await connection.execute(text("SELECT id, operating_mode FROM businesses"))
                ).all()
                modes: dict[UUID, str] = {row.id: row.operating_mode for row in rows}
                assert modes[solo_business_id] == "SOLO"
                assert modes[team_business_id] == "TEAM"

                default_business_id = uuid4()
                await connection.execute(
                    text("INSERT INTO businesses (id, name) VALUES (:id, 'New Default')"),
                    {"id": default_business_id},
                )
                assert (
                    await connection.scalar(
                        text("SELECT operating_mode FROM businesses WHERE id = :id"),
                        {"id": default_business_id},
                    )
                    == "SOLO"
                )
        finally:
            await engine.dispose()

    async def _verify_downgrade() -> None:
        engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
        try:
            async with engine.connect() as connection:
                column_count = await connection.scalar(
                    text(
                        "SELECT count(*) FROM information_schema.columns "
                        "WHERE table_name = 'businesses' AND column_name = 'operating_mode'"
                    )
                )
                index_count = await connection.scalar(
                    text(
                        "SELECT count(*) FROM pg_indexes "
                        "WHERE indexname = 'uq_idempotency_keys_create_business_actor_key'"
                    )
                )
                assert column_count == 0
                assert index_count == 0
        finally:
            await engine.dispose()

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        command.upgrade(config, "0009_evidence_human_review")
        asyncio.run(_insert_legacy_businesses())
        command.upgrade(config, "0010_business_operating_mode")
        asyncio.run(_verify_upgrade())

        command.downgrade(config, "0009_evidence_human_review")
        asyncio.run(_verify_downgrade())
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


def test_migration_0018_reconciliation_anomaly_resolutions_upgrade_and_downgrade(
    integration_database_url: str,
) -> None:
    """Validate 0018 creates resolutions table, constraints, trigger, and verifies downgrade."""
    database_name = f"recon_0018_test_{uuid4().hex}"
    migration_url = make_url(integration_database_url).set(database=database_name)
    rendered_migration_url = migration_url.render_as_string(hide_password=False)
    config = Config(str(_API_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", rendered_migration_url.replace("%", "%%"))

    asyncio.run(_create_database(integration_database_url, database_name))
    try:
        # 1. Upgrade to 0017
        command.upgrade(config, "0017_capture_v2_payment_workflow")
        assert (
            asyncio.run(_current_revision(rendered_migration_url))
            == "0017_capture_v2_payment_workflow"
        )

        # 2. Upgrade to 0018
        command.upgrade(config, "0018_reconciliation_anomaly_resolutions")
        assert (
            asyncio.run(_current_revision(rendered_migration_url))
            == "0018_reconciliation_anomaly_resolutions"
        )

        async def _verify_upgrade() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    table_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.tables "
                            "WHERE table_name = 'reconciliation_anomaly_resolutions'"
                        )
                    )
                    assert table_exists == 1

                    constraint_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.table_constraints "
                            "WHERE table_name = 'reconciliation_anomaly_resolutions' "
                            "AND constraint_name = "
                            "'uq_reconciliation_anomaly_resolutions_anomaly_id'"
                        )
                    )
                    assert constraint_exists == 1

                    trigger_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(DISTINCT trigger_name) FROM information_schema.triggers "
                            "WHERE event_object_table = 'reconciliation_anomaly_resolutions' "
                            "AND trigger_name = 'reconciliation_anomaly_resolutions_append_only'"
                        )
                    )
                    assert trigger_exists == 1
            finally:
                await engine.dispose()

        asyncio.run(_verify_upgrade())

        # 3. Downgrade to 0017
        command.downgrade(config, "0017_capture_v2_payment_workflow")
        assert (
            asyncio.run(_current_revision(rendered_migration_url))
            == "0017_capture_v2_payment_workflow"
        )

        async def _verify_downgrade() -> None:
            engine = create_async_engine(rendered_migration_url, poolclass=NullPool)
            try:
                async with engine.connect() as conn:
                    table_exists = await conn.scalar(
                        text(
                            "SELECT COUNT(*) FROM information_schema.tables "
                            "WHERE table_name = 'reconciliation_anomaly_resolutions'"
                        )
                    )
                    assert table_exists == 0
            finally:
                await engine.dispose()

        asyncio.run(_verify_downgrade())

        # 4. Re-upgrade to head
        command.upgrade(config, "head")
        assert asyncio.run(_current_revision(rendered_migration_url)) == _HEAD_REVISION
    finally:
        asyncio.run(_drop_database(integration_database_url, database_name))
