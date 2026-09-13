"""Identity provider composition for local and deployed environments."""

from recon_api.core.config.settings import Environment, Settings
from recon_api.modules.identity_access.application.ports import IdentityProvider
from recon_api.modules.identity_access.infrastructure.development_identity import (
    DevelopmentIdentityProvider,
)
from recon_api.modules.identity_access.infrastructure.supabase_identity import (
    SupabaseIdentityProvider,
)


def create_identity_provider(settings: Settings) -> IdentityProvider:
    """Select the only identity adapter allowed for the configured environment."""
    if settings.environment in {Environment.DEVELOPMENT, Environment.TEST}:
        return DevelopmentIdentityProvider(settings.environment)

    project_url = settings.supabase_project_url
    if project_url is None:
        raise ValueError("SUPABASE_PROJECT_URL is required for Supabase authentication")

    issuer = f"{str(project_url).rstrip('/')}/auth/v1"
    return SupabaseIdentityProvider(
        issuer=issuer,
        jwks_cache_seconds=settings.supabase_jwks_cache_seconds,
        jwks_timeout_seconds=settings.supabase_jwks_timeout_seconds,
    )
