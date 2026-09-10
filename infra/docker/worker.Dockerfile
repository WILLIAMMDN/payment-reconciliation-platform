FROM ghcr.io/astral-sh/uv:0.12.9@sha256:8b940d3a9d65bed080436972241af2e21c84b5e8c9193f7014ed71479ee795ff AS uv

FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c AS builder

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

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

FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c AS runtime

ENV PATH=/app/.venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Tesseract and the English/Spanish trained data are Apache-2.0 licensed. OCR is
# local to the worker image: no cloud service, API key, or client URL is used.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        tesseract-ocr \
        tesseract-ocr-eng \
        tesseract-ocr-spa \
    && rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 10001 recon \
    && adduser --system --uid 10001 --ingroup recon --home /nonexistent --no-create-home recon

WORKDIR /app

COPY --from=builder --chown=recon:recon /app/.venv /app/.venv
COPY --from=builder --chown=recon:recon /app/apps/api/alembic.ini /app/apps/api/alembic.ini
COPY --from=builder --chown=recon:recon /app/apps/api/migrations /app/apps/api/migrations
COPY --from=builder --chown=recon:recon /app/apps/api/src /app/apps/api/src
COPY --from=builder --chown=recon:recon /app/apps/worker/src /app/apps/worker/src

USER recon

CMD ["recon-worker", "run"]
