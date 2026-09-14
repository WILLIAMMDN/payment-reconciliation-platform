"""Worker configuration tests."""

import pytest
from pydantic import ValidationError

from recon_worker.config import WorkerSettings


def test_worker_settings_have_safe_development_transport_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    for variable in ("REDIS_URL", "REDIS_STREAM_NAME", "OUTBOX_BATCH_SIZE"):
        monkeypatch.delenv(variable, raising=False)
    settings = WorkerSettings()

    assert str(settings.redis_url) == "redis://localhost:6379/0"
    assert settings.redis_stream_name == "recon:events"
    assert settings.batch_size == 100


def test_worker_settings_require_async_database_driver() -> None:
    with pytest.raises(ValidationError, match=r"postgresql\+asyncpg"):
        WorkerSettings.model_validate({"database_url": "postgresql://localhost/recon"})
