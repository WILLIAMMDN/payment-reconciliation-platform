"""ASGI entry point."""

from recon_api.bootstrap.app_factory import create_app

app = create_app()
