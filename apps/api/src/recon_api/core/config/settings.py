"""Environment-backed, typed API settings."""

from enum import StrEnum
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Environment(StrEnum):
    """Supported deployment environments."""

    DEVELOPMENT = "development"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"


type LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class Settings(BaseSettings):
    """Technical configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        case_sensitive=False,
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        frozen=True,
    )

    environment: Environment = Environment.DEVELOPMENT
    application_name: str = Field(default="Payment Reconciliation API", min_length=1)
    log_level: LogLevel = "INFO"
    api_prefix: str = Field(default="/api/v1", pattern=r"^(/[A-Za-z0-9_-]+)*$")

    @field_validator("log_level", mode="before")
    @classmethod
    def normalize_log_level(cls, value: object) -> object:
        """Accept conventional lowercase environment values."""
        return value.upper() if isinstance(value, str) else value

    @field_validator("api_prefix", mode="before")
    @classmethod
    def normalize_api_prefix(cls, value: object) -> object:
        """Normalize a configurable prefix to one leading slash."""
        if not isinstance(value, str):
            return value
        segments = value.strip().strip("/")
        return f"/{segments}" if segments else ""


@lru_cache
def get_settings() -> Settings:
    """Return one immutable settings instance per process."""
    return Settings()
