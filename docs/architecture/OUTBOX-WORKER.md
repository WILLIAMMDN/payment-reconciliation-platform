# Transactional Outbox Worker

## Implemented pipeline

PostgreSQL `outbox_events` is the source of truth. The `recon-worker` process claims unpublished
rows, appends generic event envelopes to the Redis Stream `recon:events`, and then records the
delivery attempt in PostgreSQL. Redis is transport, not durable financial truth.

The dispatcher does not branch on `event_type`. Existing and future valid outbox events use the
same path without transport changes.

Manual anomaly resolution emits `reconciliation.anomaly_resolved` in the same PostgreSQL
transaction as its resolution, audit record, and completed idempotency result. The generic
dispatcher requires no event-specific change.

## Claiming and transaction boundary

Each batch runs in one PostgreSQL transaction. It selects rows where `published_at IS NULL`, orders
them by `occurred_at` and then `id`, and claims at most the configured batch size with
`FOR UPDATE SKIP LOCKED`.

The row locks remain held while each Redis `XADD` is acknowledged. Multiple dispatcher instances
can therefore claim disjoint batches. Ordering is oldest-first within a claimed batch; no global
ordering is promised across dispatcher instances.

For each event:

- A successful `XADD` increments `attempts` and sets `published_at` to the current UTC time.
- A failed `XADD` increments `attempts` and leaves `published_at` null so the event remains
  retryable.
- The original row and payload are never deleted or rewritten.

The batch transaction commits these metadata changes after processing its claimed rows.

## Redis message schema

The default stream is `recon:events`. Every entry contains string fields:

- `event_id`: stable `outbox_events.id`, unchanged across retries
- `business_id`
- `event_type`
- `aggregate_type`
- `aggregate_id`
- `occurred_at`: ISO 8601 timestamp
- `payload_json`: deterministic JSON with sorted object keys and compact separators

The dispatcher does not use pickle or Python representations and does not add secrets to the
message.

## Delivery and retry semantics

Delivery is **at least once**, never exactly once. If Redis accepts `XADD` and the process stops
before PostgreSQL commits, the row remains unpublished and a later dispatcher may append it again.
Both messages carry the same `event_id`, which is the deduplication key for future consumers.

Redis publication failures do not mark events published. Loop mode waits the configured retry delay
after a failed batch. After the configured maximum consecutive failures, the process exits with an
error so its deployment supervisor can restart it. Events remain in PostgreSQL regardless of the
attempt count. A dead-letter policy is deliberately deferred; no event is discarded after a fixed
number of attempts.

## Shutdown

Loop mode handles `SIGINT` and `SIGTERM` by setting a stop signal. It finishes and commits the
active batch, avoids starting a new batch, then closes Redis and PostgreSQL connections.

The Compose worker runs `recon-worker run` directly as the container process, so
`docker compose stop worker` delivers `SIGTERM` to that handler. The development restart policy is
`unless-stopped`, which restarts unexpected exits but honors an explicit stop.

## Local Docker Compose runtime

The local runtime contains PostgreSQL, MinIO, Redis 7.4, a one-shot `migrations` service, and the
long-running outbox `worker`. Redis persists development data in the `redis_data` volume with
append-only files enabled. The worker image installs the locked production dependency set with
`uv`, runs as a non-root user, and contains no development test or lint tools, Tesseract binary,
or OCR trained-data models.

Startup ordering is enforced by Compose:

1. PostgreSQL and Redis must pass their real health checks.
2. `migrations` runs `alembic upgrade head` once and must exit successfully.
3. `worker` starts with Docker-internal `postgres` and `redis` hostnames.

Start the complete local stack:

```bash
docker compose up
```

Add `--build` after changing the worker image inputs.

Inspect or stop only the dispatcher:

```bash
docker compose logs --follow worker
docker compose stop worker
```

Validate configuration and run the isolated end-to-end smoke test:

```bash
docker compose config --quiet
infra/scripts/smoke-worker-runtime.sh
```

The smoke test uses its own Compose project and volumes, inserts one UUID-scoped outbox event,
waits at most 30 seconds for Redis and PostgreSQL acknowledgements, checks graceful `SIGTERM`
handling, and then removes its temporary containers and volumes.

## Commands

Dispatch at most one batch and exit:

```bash
uv run --package recon-worker recon-worker dispatch-once
```

Poll until `SIGINT` or `SIGTERM`:

```bash
uv run --package recon-worker recon-worker run
```

Those host-run commands retain the worker's `localhost` defaults. If `.env.example` was copied for
Compose, override `REDIS_URL=redis://localhost:6379/0` and use a localhost `DATABASE_URL` when
running the process directly on the host.

Configuration is environment-backed:

| Variable | Default |
| --- | --- |
| `DATABASE_URL` | local `postgresql+asyncpg` development database |
| `REDIS_URL` | `redis://localhost:6379/0` |
| `REDIS_STREAM_NAME` | `recon:events` |
| `OUTBOX_BATCH_SIZE` | `100` |
| `OUTBOX_POLL_INTERVAL_SECONDS` | `1.0` |
| `OUTBOX_RETRY_DELAY_SECONDS` | `5.0` |
| `OUTBOX_MAX_CONSECUTIVE_ERRORS` | `10` |
| `LOG_LEVEL` | `INFO` |

## Retired evidence OCR consumer

The former `recon-worker consume-evidence` command, Compose `ocr-worker`, Render
sidecar process, Tesseract packages, and OCR settings are retired. Evidence
finalization no longer emits `evidence.uploaded`, so the generic dispatcher has no
new OCR trigger to publish.

Historical outbox and extraction rows are preserved. The normalized extraction read
endpoint continues to serve existing records, but no Render runtime downloads or
decodes evidence for OCR. See ADR-012 for the online OCR boundary.
