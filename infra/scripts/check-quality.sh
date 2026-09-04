#!/usr/bin/env sh
set -eu

# Quality gate validation script for the monorepo
# Runs frontend (Node/pnpm) and backend (Python/uv) verification gates

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/2] Running Frontend Quality Gates (pnpm run check) ==="
pnpm run check

echo "=== [2/2] Running Backend Quality Gates (Python / uv) ==="
echo "--> uv sync --locked --all-packages"
uv sync --locked --all-packages

echo "--> uv lock --check"
uv lock --check

echo "--> pytest apps/api/tests"
uv run --package recon-api pytest apps/api/tests

echo "--> ruff check apps/api"
uv run --package recon-api ruff check apps/api

echo "--> ruff format --check apps/api"
uv run --package recon-api ruff format --check apps/api

echo "--> mypy apps/api"
uv run --package recon-api mypy --config-file apps/api/pyproject.toml apps/api/src apps/api/tests

echo "--> API startup smoke check"
uv run --package recon-api python3 -c "from recon_api.bootstrap.app_factory import create_app; app = create_app(); assert app is not None"

echo "=== All Quality Gates Passed Successfully ==="
