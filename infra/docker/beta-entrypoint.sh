#!/bin/sh
set -eu

cd /app/apps/api

python -m recon_api.core.database.beta_bootstrap_v2
alembic -c alembic.ini upgrade head

recon-worker run &
worker_pid=$!

shutdown() {
  kill "$worker_pid" 2>/dev/null || true
}
trap shutdown EXIT INT TERM

exec uvicorn recon_api.main:app \
  --app-dir /app/apps/api/src \
  --host 0.0.0.0 \
  --port "${PORT:-10000}"
