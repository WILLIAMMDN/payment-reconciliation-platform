"""Environment-backed configuration for the outbox worker."""

import os
import socket
from functools import lru_cache
from typing import Literal

from pydantic import Field, PostgresDsn, RedisDsn, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

type LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class WorkerSettings(BaseSettings):
    """Technical settings loaded without exposing credentials in logs."""

    model_config = SettingsConfigDict(
        case_sensitive=False,
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        frozen=True,
        populate_by_name=True,
        validate_default=True,
    )

    database_url: PostgresDsn = PostgresDsn(
        "postgresql+asyncpg://recon_user:recon_dev_password_change_me@localhost:5432/recon_db"
    )
    redis_url: RedisDsn = RedisDsn("redis://localhost:6379/0")
    redis_stream_name: str = Field(
        default="recon:events", min_length=1, validation_alias="REDIS_STREAM_NAME"
    )
    batch_size: int = Field(default=100, ge=1, le=10_000, validation_alias="OUTBOX_BATCH_SIZE")
    poll_interval_seconds: float = Field(
        default=1.0, gt=0, validation_alias="OUTBOX_POLL_INTERVAL_SECONDS"
    )
    retry_delay_seconds: float = Field(
        default=5.0, gt=0, validation_alias="OUTBOX_RETRY_DELAY_SECONDS"
    )
    max_consecutive_errors: int = Field(
        default=10, ge=1, validation_alias="OUTBOX_MAX_CONSECUTIVE_ERRORS"
    )
    log_level: LogLevel = "INFO"

    # Legacy extraction settings remain parseable for historical tooling, but the
    # production WorkerRuntime and CLI do not consume them.
    s3_endpoint_url: str = Field(default="http://localhost:9000")
    s3_region: str = Field(default="us-east-1")
    s3_bucket: str = Field(default="payment-evidence")
    s3_access_key: str = Field(default="minio_admin")
    s3_secret_key: str = Field(default="minio_dev_password_change_me")
    ocr_consumer_group: str = Field(default="recon:ocr", min_length=1)
    ocr_consumer_name: str = Field(
        default_factory=lambda: f"{socket.gethostname()}-{os.getpid()}", min_length=1
    )
    ocr_batch_size: int = Field(default=10, ge=1, le=100)
    ocr_read_block_ms: int = Field(default=5_000, ge=1, le=60_000)
    ocr_reclaim_idle_ms: int = Field(default=60_000, ge=1)
    tesseract_binary: str = Field(default="tesseract", min_length=1)
    tesseract_languages: str = Field(default="spa+eng", min_length=1)
    tesseract_psm: int = Field(default=6, ge=0, le=13)
    tesseract_timeout_seconds: float = Field(default=30.0, gt=0, le=300)

    @field_validator("database_url")
    @classmethod
    def require_asyncpg_driver(cls, value: PostgresDsn) -> PostgresDsn:
        """Keep worker database operations on SQLAlchemy's async driver."""
        if value.scheme != "postgresql+asyncpg":
            raise ValueError("DATABASE_URL must use the postgresql+asyncpg scheme")
        return value

    @field_validator("log_level", mode="before")
    @classmethod
    def normalize_log_level(cls, value: object) -> object:
        """Accept conventional lowercase environment values."""
        return value.upper() if isinstance(value, str) else value


@lru_cache
def get_settings() -> WorkerSettings:
    """Return one immutable settings object per worker process."""
    return WorkerSettings()
