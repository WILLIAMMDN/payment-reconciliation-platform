#!/bin/sh
set -eu

export REDIS_URL="${REDIS_URL:-redis://red-daji956k1f9s73doo1ng:6379/0}"

cd /app/apps/api
python -m recon_api.core.database.beta_bootstrap_v2
alembic -c alembic.ini upgrade head
cd /app

recon-worker run &
outbox_pid=$!
recon-worker consume-evidence &
ocr_pid=$!

shutdown() {
  kill "$outbox_pid" "$ocr_pid" 2>/dev/null || true
}
trap shutdown EXIT INT TERM

uvicorn recon_api.main:app \
  --app-dir /app/apps/api/src \
  --host 0.0.0.0 \
  --port "${PORT:-10000}"
