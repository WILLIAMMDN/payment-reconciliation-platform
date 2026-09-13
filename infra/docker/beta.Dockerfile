FROM ghcr.io/astral-sh/uv:0.12.9 AS uv
FROM python:3.12.12-slim-bookworm AS builder

ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY --from=uv /uv /uvx /bin/
COPY pyproject.toml uv.lock README.md ./
COPY apps/api/pyproject.toml apps/api/pyproject.toml
COPY apps/worker/pyproject.toml apps/worker/pyproject.toml
RUN uv sync --locked --package recon-worker --no-dev --no-install-workspace
COPY apps/api/alembic.ini apps/api/alembic.ini
COPY apps/api/migrations apps/api/migrations
COPY apps/api/src apps/api/src
COPY apps/worker/src apps/worker/src
RUN uv sync --locked --package recon-worker --no-dev

FROM python:3.12.12-slim-bookworm AS runtime
ENV PATH=/app/.venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=10000
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng tesseract-ocr-spa && rm -rf /var/lib/apt/lists/*
RUN addgroup --system --gid 10001 recon && adduser --system --uid 10001 --ingroup recon --home /nonexistent --no-create-home recon
WORKDIR /app
COPY --from=builder --chown=recon:recon /app/.venv /app/.venv
COPY --from=builder --chown=recon:recon /app/apps/api /app/apps/api
COPY --from=builder --chown=recon:recon /app/apps/worker /app/apps/worker
COPY --chown=recon:recon infra/docker/beta-entrypoint.sh /app/beta-entrypoint.sh
RUN chmod +x /app/beta-entrypoint.sh
USER recon
ENTRYPOINT ["/app/beta-entrypoint.sh"]
