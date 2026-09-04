# Database conventions

- PostgreSQL.
- IDs: UUID/UUIDv7 si la librería elegida lo soporta de forma estable.
- snake_case.
- created_at/updated_at TIMESTAMPTZ UTC.
- money: NUMERIC(18,2) inicialmente + currency CHAR(3).
- No FLOAT/REAL para dinero.
- Soft delete sólo donde tenga sentido no financiero; movimientos financieros usan status/reversal.
- FK explícitas.
- CHECK constraints para cantidades >= 0 cuando aplique.
- Índices compuestos comienzan por tenant_id en queries multi-tenant frecuentes.
- JSONB sólo para payloads extensibles (extraction raw, provider metadata), nunca como sustituto del modelo relacional principal.
