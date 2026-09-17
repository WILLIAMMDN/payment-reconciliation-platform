#!/bin/bash
set -Eeuo pipefail

export REDIS_URL="${REDIS_URL:-redis://red-daji956k1f9s73doo1ng:6379/0}"

cd /app

# Never publish application code against an older schema. Alembic upgrades are
# transactional and idempotent; a failure stops the container before API or
# outbox processes can observe a partially upgraded release.
alembic --config apps/api/alembic.ini upgrade head

recon-worker run &
outbox_pid=$!

uvicorn recon_api.main:app \
  --app-dir /app/apps/api/src \
  --host 0.0.0.0 \
  --port "${PORT:-10000}" &
api_pid=$!

shutdown() {
  trap - EXIT INT TERM
  kill -TERM "$api_pid" "$outbox_pid" 2>/dev/null || true
  wait "$api_pid" 2>/dev/null || true
  wait "$outbox_pid" 2>/dev/null || true
}

trap 'shutdown; exit 0' INT TERM
trap shutdown EXIT

# The beta container is healthy only while both the API and the outbox
# dispatcher are alive. Exit when either process stops so the platform can
# replace the complete unit.
set +e
wait -n "$api_pid" "$outbox_pid"
exit_code=$?
set -e

shutdown
exit "$exit_code"
