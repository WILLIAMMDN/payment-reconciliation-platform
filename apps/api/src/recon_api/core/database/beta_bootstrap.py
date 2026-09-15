"""Guarded one-time bootstrap for the isolated beta database."""

import asyncio

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    Text,
    UniqueConstraint,
    func,
    inspect,
    select,
    update,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID, insert
from sqlalchemy.engine import Connection

from recon_api.core.config.settings import get_settings
from recon_api.core.database.factories import create_database_engine

PARTIAL_TABLES = {"sales", "payments", "payment_allocations", "cash_movements"}
POST_0005_TABLES = {
    "cash_closes",
    "payment_evidence",
    "payment_evidence_extractions",
    "payment_evidence_reviews",
    "payment_duplicate_candidates",
    "reconciliation_runs",
    "reconciliation_anomalies",
}


def _missing_0005_tables(metadata: MetaData) -> tuple[Table, Table, Table]:
    businesses = metadata.tables["businesses"]
    users = metadata.tables["users"]
    idempotency = Table(
        "idempotency_keys",
        metadata,
        Column("id", UUID(as_uuid=True), primary_key=True),
        Column("business_id", UUID(as_uuid=True), ForeignKey(businesses.c.id), nullable=False),
        Column("key", Text, nullable=False),
        Column("command_name", String(64), nullable=False),
        Column("target_id", Text, nullable=False),
        Column("request_hash", String(64), nullable=False),
        Column("actor_user_id", UUID(as_uuid=True), ForeignKey(users.c.id), nullable=False),
        Column("response_status", Integer),
        Column("response_body", JSONB),
        Column("result_entity_type", String(64)),
        Column("result_entity_id", UUID(as_uuid=True)),
        Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
        Column("completed_at", DateTime(timezone=True)),
        Column("expires_at", DateTime(timezone=True)),
        CheckConstraint("char_length(key) > 0", name="ck_idempotency_keys_key_not_empty"),
        CheckConstraint(
            "(response_status IS NULL AND response_body IS NULL AND completed_at IS NULL) OR "
            "(response_status IS NOT NULL AND response_body IS NOT NULL AND "
            "completed_at IS NOT NULL)",
            name="ck_idempotency_keys_completion_consistent",
        ),
        UniqueConstraint("business_id", "key", name="uq_idempotency_keys_business_id_key"),
    )
    Index("ix_idempotency_keys_business_id", idempotency.c.business_id)
    audit = Table(
        "audit_events",
        metadata,
        Column("id", UUID(as_uuid=True), primary_key=True),
        Column("business_id", UUID(as_uuid=True), ForeignKey(businesses.c.id), nullable=False),
        Column("actor_user_id", UUID(as_uuid=True), ForeignKey(users.c.id), nullable=False),
        Column("entity_type", String(64), nullable=False),
        Column("entity_id", UUID(as_uuid=True), nullable=False),
        Column("action", String(64), nullable=False),
        Column("occurred_at", DateTime(timezone=True), nullable=False),
        Column("request_id", String(128), nullable=False),
        Column("before_json", JSONB),
        Column("after_json", JSONB, nullable=False),
    )
    Index("ix_audit_events_business_id_occurred_at", audit.c.business_id, audit.c.occurred_at)
    outbox = Table(
        "outbox_events",
        metadata,
        Column("id", UUID(as_uuid=True), primary_key=True),
        Column("business_id", UUID(as_uuid=True), ForeignKey(businesses.c.id), nullable=False),
        Column("event_type", String(64), nullable=False),
        Column("aggregate_type", String(64), nullable=False),
        Column("aggregate_id", UUID(as_uuid=True), nullable=False),
        Column("payload", JSONB, nullable=False),
        Column("occurred_at", DateTime(timezone=True), nullable=False),
        Column("published_at", DateTime(timezone=True)),
        Column("attempts", Integer, nullable=False, server_default="0"),
        CheckConstraint("attempts >= 0", name="ck_outbox_events_attempts_non_negative"),
    )
    Index("ix_outbox_events_unpublished", outbox.c.published_at, outbox.c.occurred_at)
    return idempotency, audit, outbox


async def bootstrap() -> None:
    engine = create_database_engine(get_settings())
    try:
        async with engine.begin() as connection:
            metadata = MetaData()
            await connection.run_sync(
                metadata.reflect, schema=None, only=["alembic_version", "businesses", "users"]
            )
            version_table = metadata.tables["alembic_version"]
            version = await connection.scalar(select(version_table.c.version_num))
            if version == "0004_shift_currency_snapshot":

                def inspect_state(sync_connection: Connection) -> tuple[set[str], set[str]]:
                    inspector = inspect(sync_connection)
                    names = set(inspector.get_table_names())
                    uniques = {
                        item["name"]
                        for item in inspector.get_unique_constraints("shifts")
                        if item["name"] is not None
                    }
                    return names, uniques

                names, uniques = await connection.run_sync(inspect_state)
                if POST_0005_TABLES & names:
                    raise RuntimeError(
                        "Beta bootstrap refused: later migration tables already exist"
                    )
                if not PARTIAL_TABLES.issubset(names):
                    raise RuntimeError(
                        "Beta bootstrap refused: expected partial 0005 tables are missing"
                    )
                if "uq_shifts_id_business_id" not in uniques:
                    raise RuntimeError(
                        "Beta bootstrap refused: shift tenant identity constraint is missing"
                    )
                for table_name in PARTIAL_TABLES:
                    table = Table(table_name, MetaData(), autoload_with=connection.sync_engine)
                    count = await connection.scalar(select(func.count()).select_from(table))
                    if count:
                        raise RuntimeError(f"Beta bootstrap refused: {table_name} is not empty")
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
            await connection.run_sync(storage_metadata.reflect, schema="storage", only=["buckets"])
            buckets = storage_metadata.tables["storage.buckets"]
            statement = insert(buckets).values(
                id="payment-evidence",
                name="payment-evidence",
                public=False,
                file_size_limit=10 * 1024 * 1024,
                allowed_mime_types=["image/jpeg", "image/png", "image/webp"],
            )
            await connection.execute(
                statement.on_conflict_do_update(
                    index_elements=[buckets.c.id],
                    set_={
                        "public": False,
                        "file_size_limit": 10 * 1024 * 1024,
                        "allowed_mime_types": ["image/jpeg", "image/png", "image/webp"],
                    },
                )
            )
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(bootstrap())
