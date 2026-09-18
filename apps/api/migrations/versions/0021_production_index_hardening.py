"""Harden production foreign-key indexes and remove a drifted duplicate index.

Revision ID: 0021_production_index_hardening
Revises: 0020_harden_resolution_trigger_search_path
Create Date: 2026-09-18
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0021_production_index_hardening"
down_revision: str | Sequence[str] | None = "0020_harden_resolution_trigger_search_path"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_CREATE_MISSING_FK_INDEXES = r"""
DO $$
DECLARE
    fk record;
    index_name text;
    columns_sql text;
BEGIN
    FOR fk IN
        SELECT
            c.conrelid AS table_oid,
            n.nspname AS schema_name,
            t.relname AS table_name,
            c.conname AS constraint_name,
            array_agg(a.attname ORDER BY key_column.ordinality) AS columns
        FROM pg_constraint AS c
        JOIN pg_class AS t ON t.oid = c.conrelid
        JOIN pg_namespace AS n ON n.oid = t.relnamespace
        JOIN unnest(c.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
            ON TRUE
        JOIN pg_attribute AS a
            ON a.attrelid = c.conrelid
            AND a.attnum = key_column.attnum
        WHERE c.contype = 'f'
            AND n.nspname = 'public'
        GROUP BY c.conrelid, n.nspname, t.relname, c.conname
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_index AS ix
            WHERE ix.indrelid = fk.table_oid
                AND ix.indisvalid
                AND ix.indisready
                AND (
                    SELECT array_agg(att.attname ORDER BY index_column.ordinality)
                    FROM unnest(ix.indkey) WITH ORDINALITY
                        AS index_column(attnum, ordinality)
                    JOIN pg_attribute AS att
                        ON att.attrelid = ix.indrelid
                        AND att.attnum = index_column.attnum
                    WHERE index_column.ordinality <= cardinality(fk.columns)
                ) = fk.columns
        ) THEN
            SELECT string_agg(format('%I', column_name), ', ')
            INTO columns_sql
            FROM unnest(fk.columns) AS column_name;

            index_name := format(
                'ix_fk_0021_%s_%s',
                left(fk.table_name, 30),
                substr(md5(fk.table_name || ':' || fk.constraint_name), 1, 12)
            );

            EXECUTE format(
                'CREATE INDEX %I ON %I.%I (%s)',
                index_name,
                fk.schema_name,
                fk.table_name,
                columns_sql
            );
        END IF;
    END LOOP;
END
$$;
"""


_DROP_DRIFTED_SHIFT_DUPLICATE = r"""
DO $$
BEGIN
    IF to_regclass('public.ix_shifts_id_business_lookup') IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conrelid = 'public.shifts'::regclass
                AND conname = 'uq_shifts_id_business_id'
                AND contype = 'u'
        )
    THEN
        ALTER TABLE public.shifts
            DROP CONSTRAINT uq_shifts_id_business_id;
    END IF;
END
$$;
"""


def upgrade() -> None:
    """Add only missing FK coverage and remove the known production duplicate."""
    op.execute(_CREATE_MISSING_FK_INDEXES)
    op.execute(_DROP_DRIFTED_SHIFT_DUPLICATE)


def downgrade() -> None:
    """Restore the legacy unique constraint and remove indexes created here."""
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint
                WHERE conrelid = 'public.shifts'::regclass
                    AND conname = 'uq_shifts_id_business_id'
                    AND contype = 'u'
            )
            THEN
                ALTER TABLE public.shifts
                    ADD CONSTRAINT uq_shifts_id_business_id
                    UNIQUE (id, business_id);
            END IF;
        END
        $$;
        """
    )
    op.execute(
        """
        DO $$
        DECLARE
            target_index record;
        BEGIN
            FOR target_index IN
                SELECT schemaname, indexname
                FROM pg_indexes
                WHERE schemaname = 'public'
                    AND indexname LIKE 'ix_fk_0021_%'
            LOOP
                EXECUTE format(
                    'DROP INDEX IF EXISTS %I.%I',
                    target_index.schemaname,
                    target_index.indexname
                );
            END LOOP;
        END
        $$;
        """
    )
