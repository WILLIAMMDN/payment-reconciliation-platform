"""SQLAlchemy persistence models owned by the businesses module."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.domain.enums import BusinessRole


class BusinessRecord(Base):
    """Persistent business root for all future product-owned data."""

    __tablename__ = "businesses"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="ck_businesses_name_not_blank"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_businesses_currency_iso_format"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="PEN", server_default="PEN"
    )
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="America/Lima", server_default="America/Lima"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class MembershipRecord(Base):
    """Persistent many-to-many association between users and businesses."""

    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("business_id", "user_id", name="uq_memberships_business_id_user_id"),
        CheckConstraint(
            "role IN ('OWNER', 'ADMIN', 'WORKER')",
            name="ck_memberships_role",
        ),
        Index("ix_memberships_user_id_business_id", "user_id", "business_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    role: Mapped[BusinessRole] = mapped_column(
        Enum(BusinessRole, native_enum=False, create_constraint=False, length=16),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
