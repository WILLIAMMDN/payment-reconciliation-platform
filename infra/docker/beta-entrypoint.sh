#!/bin/sh
set -eu

export REDIS_URL="${REDIS_URL:-redis://red-daji956k1f9s73doo1ng:6379/0}"

# Database bootstrap/migrations are release-time operations. The beta database
# is already at the canonical Alembic head, so never block a free-tier cold
# start on DDL checks before the HTTP server can accept traffic.
cd /app

recon-worker run &
outbox_pid=$!
recon-worker consume-evidence &
ocr_pid=$!

shutdown() {
  kill "$outbox_pid" "$ocr_pid" 2>/dev/null || true
}
trap shutdown EXIT INT TERM

exec uvicorn recon_api.main:app \
  --app-dir /app/apps/api/src \
  --host 0.0.0.0 \
  --port "${PORT:-10000}"
