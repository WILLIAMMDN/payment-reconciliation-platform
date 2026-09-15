"""Guarded bootstrap for the isolated beta database."""

import asyncio

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection

from recon_api.core.config.settings import get_settings
from recon_api.core.database.factories import create_database_engine

REQUIRED_0005_TABLES = {
    "sales",
    "payments",
    "payment_allocations",
    "cash_movements",
    "idempotency_keys",
    "audit_events",
    "outbox_events",
}
POST_0005_TABLES = {
    "cash_closes",
    "payment_evidence",
    "payment_evidence_extractions",
    "payment_evidence_reviews",
    "payment_duplicate_candidates",
    "reconciliation_runs",
    "reconciliation_anomalies",
}


async def bootstrap() -> None:
    engine = create_database_engine(get_settings())
    try:
        async with engine.begin() as connection:
            version = await connection.scalar(
                text("select version_num from public.alembic_version")
            )
            if version == "0004_shift_currency_snapshot":

                def inspect_state(sync_connection: Connection) -> tuple[set[str], set[str]]:
                    inspector = inspect(sync_connection)
                    names = set(inspector.get_table_names(schema="public"))
                    shift_uniques = {
                        item["name"]
                        for item in inspector.get_unique_constraints("shifts", schema="public")
                        if item["name"] is not None
                    }
                    return names, shift_uniques

                names, shift_uniques = await connection.run_sync(inspect_state)
                if not REQUIRED_0005_TABLES.issubset(names):
                    missing = sorted(REQUIRED_0005_TABLES - names)
                    raise RuntimeError(f"Beta bootstrap refused: missing 0005 tables: {missing}")
                if POST_0005_TABLES & names:
                    raise RuntimeError(
                        "Beta bootstrap refused: later migration tables already exist"
                    )
                if "uq_shifts_id_business_id" not in shift_uniques:
                    raise RuntimeError("Beta bootstrap refused: shift tenant constraint is missing")
                for table_name in sorted(REQUIRED_0005_TABLES):
                    count = await connection.scalar(
                        text(f"select count(*) from public.{table_name}")  # noqa: S608
                    )
                    if count:
                        raise RuntimeError(f"Beta bootstrap refused: {table_name} contains rows")
                await connection.execute(
                    text(
                        "update public.alembic_version "
                        "set version_num='0005_financial_cash_ledger' "
                        "where version_num='0004_shift_currency_snapshot'"
                    )
                )

            await connection.execute(
                text(
                    "insert into storage.buckets "
                    "(id, name, public, file_size_limit, allowed_mime_types) "
                    "values ('payment-evidence', 'payment-evidence', false, 10485760, "
                    "array['image/jpeg','image/png','image/webp']) "
                    "on conflict (id) do update set "
                    "public=false, file_size_limit=excluded.file_size_limit, "
                    "allowed_mime_types=excluded.allowed_mime_types"
                )
            )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(bootstrap())
