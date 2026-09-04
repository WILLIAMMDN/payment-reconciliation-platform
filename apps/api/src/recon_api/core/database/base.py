"""Declarative metadata root used by Alembic and future module-owned models."""

from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Shared SQLAlchemy declarative metadata without product tables."""
