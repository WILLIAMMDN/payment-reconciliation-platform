"""Corrected guarded bootstrap for the isolated beta database."""

import asyncio

from sqlalchemy import MetaData, inspect, select, text, update
from sqlalchemy.dialects.postgresql import insert

from recon_api.core.config.settings import get_settings
from recon_api.core.database.beta_bootstrap import (
    MISSING_0005_TABLES,
    PARTIAL_TABLES,
    POST_0005_TABLES,
    _missing_0005_tables,
)
from recon_api.core.database.factories import create_database_engine


async def bootstrap() -> None:
    engine = create_database_engine(get_settings())
    try:
        async with engine.begin() as connection:
            metadata = MetaData()
            await connection.run_sync(
                metadata.reflect,
                only=["alembic_version", "businesses", "users"],
            )
            version_table = metadata.tables["alembic_version"]
            version = await connection.scalar(select(version_table.c.version_num))
            if version == "0004_shift_currency_snapshot":
                def inspect_state(sync_connection):
                    inspector = inspect(sync_connection)
                    return (
                        set(inspector.get_table_names()),
                        {item["name"] for item in inspector.get_unique_constraints("shifts")},
                    )

                names, uniques = await connection.run_sync(inspect_state)
                if POST_0005_TABLES & names or MISSING_0005_TABLES & names:
                    raise RuntimeError("Beta bootstrap refused: unexpected migration tables")
                if not PARTIAL_TABLES.issubset(names):
                    raise RuntimeError("Beta bootstrap refused: partial 0005 tables are missing")
                if "uq_shifts_id_business_id" not in uniques:
                    raise RuntimeError("Beta bootstrap refused: shift tenant constraint is missing")
                for table_name in sorted(PARTIAL_TABLES):
                    count = await connection.scalar(text(f"select count(*) from {table_name}"))
                    if count:
                        raise RuntimeError(f"Beta bootstrap refused: {table_name} contains rows")

                missing = _missing_0005_tables(metadata)
                await connection.run_sync(
                    lambda sync_connection: metadata.create_all(
                        sync_connection, tables=list(missing), checkfirst=True
                    )
                )
                await connection.execute(
                    update(version_table)
                    .where(version_table.c.version_num == "0004_shift_currency_snapshot")
                    .values(version_num="0005_financial_cash_ledger")
                )

            storage_metadata = MetaData()
            await connection.run_sync(
                storage_metadata.reflect,
                schema="storage",
                only=["buckets"],
            )
            buckets = storage_metadata.tables["storage.buckets"]
            bucket = insert(buckets).values(
                id="payment-evidence",
                name="payment-evidence",
                public=False,
                file_size_limit=10485760,
                allowed_mime_types=["image/jpeg", "image/png", "image/webp"],
            )
            await connection.execute(
                bucket.on_conflict_do_update(
                    index_elements=[buckets.c.id],
                    set_={"public": False},
                )
            )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(bootstrap())
