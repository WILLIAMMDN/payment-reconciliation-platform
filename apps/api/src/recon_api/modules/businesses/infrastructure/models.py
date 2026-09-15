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
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
    InvitationStatus,
    MembershipStatus,
)


class BusinessRecord(Base):
    """Persistent business root for all future product-owned data."""

    __tablename__ = "businesses"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="ck_businesses_name_not_blank"),
        CheckConstraint("currency ~ '^[A-Z]{3}$'", name="ck_businesses_currency_iso_format"),
        CheckConstraint(
            "operating_mode IN ('SOLO', 'TEAM')",
            name="ck_businesses_operating_mode",
        ),
        CheckConstraint(
            "workflow_mode IN ('FULL', 'DIGITAL_ONLY')",
            name="ck_businesses_workflow_mode",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="PEN", server_default="PEN"
    )
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="America/Lima", server_default="America/Lima"
    )
    operating_mode: Mapped[BusinessOperatingMode] = mapped_column(
        Enum(BusinessOperatingMode, native_enum=False, create_constraint=False, length=8),
        nullable=False,
        default=BusinessOperatingMode.SOLO,
        server_default=BusinessOperatingMode.SOLO.value,
    )
    workflow_mode: Mapped[BusinessWorkflowMode] = mapped_column(
        Enum(BusinessWorkflowMode, native_enum=False, create_constraint=False, length=16),
        nullable=False,
        default=BusinessWorkflowMode.FULL,
        server_default=BusinessWorkflowMode.FULL.value,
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
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE')",
            name="ck_memberships_status",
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
    status: Mapped[MembershipStatus] = mapped_column(
        Enum(MembershipStatus, native_enum=False, create_constraint=False, length=16),
        nullable=False,
        default=MembershipStatus.ACTIVE,
        server_default=MembershipStatus.ACTIVE.value,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class BusinessInvitationRecord(Base):
    """One-time invitation whose raw bearer token is never persisted."""

    __tablename__ = "business_invitations"
    __table_args__ = (
        CheckConstraint(
            "role IN ('ADMIN', 'WORKER')",
            name="ck_business_invitations_role",
        ),
        CheckConstraint(
            "status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')",
            name="ck_business_invitations_status",
        ),
        CheckConstraint(
            "email = lower(btrim(email)) AND char_length(email) > 3",
            name="ck_business_invitations_email_normalized",
        ),
        CheckConstraint(
            "token_hash ~ '^[0-9a-f]{64}$'",
            name="ck_business_invitations_token_hash_sha256",
        ),
        CheckConstraint(
            "expires_at > created_at",
            name="ck_business_invitations_expiry_after_creation",
        ),
        CheckConstraint(
            "(status = 'PENDING' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NULL) OR "
            "(status = 'ACCEPTED' AND accepted_by_user_id IS NOT NULL "
            "AND accepted_at IS NOT NULL AND revoked_at IS NULL) OR "
            "(status = 'REVOKED' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NOT NULL) OR "
            "(status = 'EXPIRED' AND accepted_by_user_id IS NULL AND accepted_at IS NULL "
            "AND revoked_at IS NULL)",
            name="ck_business_invitations_lifecycle",
        ),
        Index(
            "ix_business_invitations_business_status_created",
            "business_id",
            "status",
            "created_at",
        ),
        Index(
            "uq_business_invitations_pending_email",
            "business_id",
            "email",
            unique=True,
            postgresql_where=text("status = 'PENDING'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    role: Mapped[BusinessRole] = mapped_column(
        Enum(BusinessRole, native_enum=False, create_constraint=False, length=16),
        nullable=False,
    )
    status: Mapped[InvitationStatus] = mapped_column(
        Enum(InvitationStatus, native_enum=False, create_constraint=False, length=16),
        nullable=False,
        default=InvitationStatus.PENDING,
        server_default=InvitationStatus.PENDING.value,
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    invited_by_user_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    accepted_by_user_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
