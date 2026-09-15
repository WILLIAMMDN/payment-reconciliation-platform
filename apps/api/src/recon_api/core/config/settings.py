"""Environment-backed, typed API settings."""

from enum import StrEnum
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, HttpUrl, PostgresDsn, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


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
        validate_default=True,
    )

    environment: Environment = Environment.DEVELOPMENT
    application_name: str = Field(default="Payment Reconciliation API", min_length=1)
    log_level: LogLevel = "INFO"
    api_prefix: str = Field(default="/api/v1", pattern=r"^(/[A-Za-z0-9_-]+)*$")
    database_url: PostgresDsn = PostgresDsn(
        "postgresql+asyncpg://recon_user:recon_dev_password_change_me@localhost:5432/recon_db"
    )
    database_pool_size: int = Field(default=5, ge=1)
    database_max_overflow: int = Field(default=10, ge=0)
    database_pool_timeout_seconds: float = Field(default=30.0, gt=0)
    database_pool_recycle_seconds: int = Field(default=1800, ge=0)
    database_connect_timeout_seconds: float = Field(default=10.0, gt=0)
    cors_allowed_origins: Annotated[tuple[str, ...], NoDecode] = Field(
        default=("http://localhost:4200", "http://127.0.0.1:4200")
    )
    s3_endpoint_url: str = Field(default="http://localhost:9000")
    s3_region: str = Field(default="us-east-1")
    s3_bucket: str = Field(default="payment-evidence")
    s3_branding_bucket: str = Field(default="business-branding")
    s3_access_key: str = Field(default="minio_admin")
    s3_secret_key: str = Field(default="minio_dev_password_change_me")
    s3_presign_ttl_seconds: int = Field(default=900, ge=1)
    s3_auto_provision: bool = Field(default=False)
    supabase_project_url: HttpUrl | None = None
    supabase_jwks_cache_seconds: int = Field(default=300, ge=1, le=600)
    supabase_jwks_timeout_seconds: float = Field(default=5.0, gt=0, le=30)

    @model_validator(mode="after")
    def require_supabase_for_deployed_environments(self) -> "Settings":
        """Fail fast when a deployed environment cannot verify Supabase identities."""
        if self.environment in {Environment.STAGING, Environment.PRODUCTION}:
            if self.supabase_project_url is None:
                raise ValueError("SUPABASE_PROJECT_URL is required in staging and production")
            if self.supabase_project_url.scheme != "https":
                raise ValueError("SUPABASE_PROJECT_URL must use HTTPS in staging and production")
        return self

    @field_validator("cors_allowed_origins", mode="before")
    @classmethod
    def normalize_cors_allowed_origins(cls, value: object) -> object:
        """Parse comma-separated string or sequence into a tuple of origins."""
        if isinstance(value, str):
            trimmed = value.strip()
            if not trimmed:
                return ()
            if trimmed.startswith("[") and trimmed.endswith("]"):
                trimmed = trimmed[1:-1]
            return tuple(
                origin.strip().strip('"').strip("'")
                for origin in trimmed.split(",")
                if origin.strip().strip('"').strip("'")
            )
        if isinstance(value, (list, tuple)):
            return tuple(str(origin).strip() for origin in value if str(origin).strip())
        return value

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

    @field_validator("database_url")
    @classmethod
    def require_asyncpg_driver(cls, value: PostgresDsn) -> PostgresDsn:
        """Keep runtime and migration connections on the supported async driver."""
        if value.scheme != "postgresql+asyncpg":
            raise ValueError("DATABASE_URL must use the postgresql+asyncpg scheme")
        return value


@lru_cache
def get_settings() -> Settings:
    """Return one immutable settings instance per process."""
    return Settings()
