"""FastAPI application factory and composition root."""

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from recon_api import __version__
from recon_api.bootstrap.lifecycle import application_lifespan
from recon_api.core.config.settings import Settings, get_settings
from recon_api.core.database.boundary import Database
from recon_api.core.errors.handlers import register_error_handlers
from recon_api.core.logging.configuration import configure_logging
from recon_api.core.logging.request_id import RequestIdMiddleware
from recon_api.modules.branches.presentation.router import router as branches_router
from recon_api.modules.business_branding.presentation.router import (
    router as business_branding_router,
)
from recon_api.modules.businesses.presentation.router import router as businesses_router
from recon_api.modules.businesses.presentation.team_router import (
    invitations_router,
    team_router,
)
from recon_api.modules.cash_movements.presentation.router import router as cash_movements_router
from recon_api.modules.closing.presentation.router import router as closing_router
from recon_api.modules.identity_access.infrastructure.factory import create_identity_provider
from recon_api.modules.payments.presentation.review_router import router as evidence_review_router
from recon_api.modules.payments.presentation.router import router as payments_router
from recon_api.modules.platform.presentation.router import router as platform_router
from recon_api.modules.pos_integrations.presentation.router import (
    external_sales_router,
)
from recon_api.modules.pos_integrations.presentation.router import (
    integration_router as pos_integrations_router,
)
from recon_api.modules.reconciliation.presentation.router import router as reconciliation_router
from recon_api.modules.registers.presentation.router import router as registers_router
from recon_api.modules.sales.presentation.router import router as sales_router
from recon_api.modules.shifts.presentation.router import router as shifts_router
from recon_api.modules.subscriptions.presentation.router import router as subscriptions_router


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure one API application instance."""
    resolved_settings = settings or get_settings()
    configure_logging(resolved_settings.log_level)

    app = FastAPI(
        title=resolved_settings.application_name,
        version=__version__,
        lifespan=application_lifespan,
        docs_url=f"{resolved_settings.api_prefix}/docs",
        openapi_url=f"{resolved_settings.api_prefix}/openapi.json",
        swagger_ui_oauth2_redirect_url=(f"{resolved_settings.api_prefix}/docs/oauth2-redirect"),
        redoc_url=None,
    )
    app.state.settings = resolved_settings
    app.state.database = Database.from_settings(resolved_settings)
    app.state.identity_provider = create_identity_provider(resolved_settings)

    register_error_handlers(app)
    app.add_middleware(RequestIdMiddleware)
    if resolved_settings.cors_allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(resolved_settings.cors_allowed_origins),
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "X-Business-Id",
                "X-Development-User-Id",
                "X-Development-User-Email",
                "X-Request-Id",
                "Idempotency-Key",
            ],
        )

    app.include_router(platform_router)
    app.include_router(businesses_router, prefix=resolved_settings.api_prefix)
    app.include_router(business_branding_router, prefix=resolved_settings.api_prefix)
    app.include_router(team_router, prefix=resolved_settings.api_prefix)
    app.include_router(invitations_router, prefix=resolved_settings.api_prefix)
    app.include_router(branches_router, prefix=resolved_settings.api_prefix)
    app.include_router(registers_router, prefix=resolved_settings.api_prefix)
    app.include_router(shifts_router, prefix=resolved_settings.api_prefix)
    app.include_router(sales_router, prefix=resolved_settings.api_prefix)
    app.include_router(payments_router, prefix=resolved_settings.api_prefix)
    app.include_router(pos_integrations_router, prefix=resolved_settings.api_prefix)
    app.include_router(external_sales_router, prefix=resolved_settings.api_prefix)
    app.include_router(evidence_review_router, prefix=resolved_settings.api_prefix)
    app.include_router(cash_movements_router, prefix=resolved_settings.api_prefix)
    app.include_router(closing_router, prefix=resolved_settings.api_prefix)
    app.include_router(reconciliation_router, prefix=resolved_settings.api_prefix)
    app.include_router(subscriptions_router, prefix=resolved_settings.api_prefix)

    return app
