#!/usr/bin/env bash
set -Eeuo pipefail

script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repository_root="$(cd -- "${script_directory}/../.." && pwd)"
cd "${repository_root}"

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-recon_worker_smoke_$$}"
export POSTGRES_PORT="${POSTGRES_PORT:-0}"
export REDIS_PORT="${REDIS_PORT:-0}"

postgres_user="${POSTGRES_USER:-recon_user}"
postgres_database="${POSTGRES_DB:-recon_db}"
stream_name="recon:events"
business_id="$(tr -d '\n' </proc/sys/kernel/random/uuid)"
event_id="$(tr -d '\n' </proc/sys/kernel/random/uuid)"
aggregate_id="$(tr -d '\n' </proc/sys/kernel/random/uuid)"

cleanup() {
  docker compose down --volumes --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Starting isolated worker runtime smoke environment (${COMPOSE_PROJECT_NAME})..."
docker compose up --detach --build postgres redis migrations worker

migrations_container="$(docker compose ps --all --quiet migrations)"
worker_container="$(docker compose ps --all --quiet worker)"
if [[ -z "${migrations_container}" || -z "${worker_container}" ]]; then
  echo "Expected migrations and worker containers were not created." >&2
  docker compose ps --all >&2
  exit 1
fi

migrations_exit_code="$(docker inspect --format '{{.State.ExitCode}}' "${migrations_container}")"
if [[ "${migrations_exit_code}" != "0" ]]; then
  echo "Migrations failed with exit code ${migrations_exit_code}." >&2
  docker compose logs --no-color migrations >&2
  exit 1
fi

worker_running="$(docker inspect --format '{{.State.Running}}' "${worker_container}")"
if [[ "${worker_running}" != "true" ]]; then
  echo "Worker is not running after migrations completed." >&2
  docker compose logs --no-color worker >&2
  exit 1
fi

docker compose exec --no-TTY postgres psql \
  --username "${postgres_user}" \
  --dbname "${postgres_database}" \
  --set ON_ERROR_STOP=1 <<SQL
INSERT INTO businesses (id, name)
VALUES ('${business_id}', 'Worker runtime smoke ${business_id}');

INSERT INTO outbox_events (
  id,
  business_id,
  event_type,
  aggregate_type,
  aggregate_id,
  payload,
  occurred_at
)
VALUES (
  '${event_id}',
  '${business_id}',
  'runtime.smoke',
  'runtime_smoke',
  '${aggregate_id}',
  '{"smoke_test":true}'::jsonb,
  now()
);
SQL

published="false"
streamed="false"
for _attempt in $(seq 1 30); do
  publication_state="$(
    docker compose exec --no-TTY postgres psql \
      --username "${postgres_user}" \
      --dbname "${postgres_database}" \
      --tuples-only \
      --no-align \
      --command "SELECT published_at IS NOT NULL AND attempts >= 1 FROM outbox_events WHERE id = '${event_id}';"
  )"
  if [[ "${publication_state}" == "t" ]]; then
    published="true"
  fi

  if docker compose exec --no-TTY redis redis-cli --raw XRANGE "${stream_name}" - + \
    | awk -v expected="${event_id}" '
        previous == "event_id" && $0 == expected { found = 1 }
        { previous = $0 }
        END { exit(found ? 0 : 1) }
      '; then
    streamed="true"
  fi

  if [[ "${published}" == "true" && "${streamed}" == "true" ]]; then
    break
  fi
  sleep 1
done

if [[ "${published}" != "true" || "${streamed}" != "true" ]]; then
  echo "Timed out waiting for event ${event_id} to reach PostgreSQL and Redis." >&2
  docker compose logs --no-color worker >&2
  exit 1
fi

echo "Event ${event_id} was published and recorded successfully."

docker compose stop --timeout 15 worker
worker_exit_code="$(docker inspect --format '{{.State.ExitCode}}' "${worker_container}")"
if [[ "${worker_exit_code}" != "0" ]]; then
  echo "Worker did not exit cleanly after SIGTERM (exit ${worker_exit_code})." >&2
  docker compose logs --no-color worker >&2
  exit 1
fi

if ! docker compose logs --no-color worker | grep -q '"event":"worker_stopped"'; then
  echo "Worker did not log graceful shutdown after SIGTERM." >&2
  docker compose logs --no-color worker >&2
  exit 1
fi

echo "Worker handled SIGTERM and exited cleanly."
