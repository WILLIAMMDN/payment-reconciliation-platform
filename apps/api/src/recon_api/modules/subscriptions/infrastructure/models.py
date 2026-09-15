"""SQLAlchemy records for global plans and tenant-scoped subscriptions."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.subscriptions.domain.enums import (
    EntitlementValueType,
    SubscriptionStatus,
)


class PlanRecord(Base):
    """Global, operator-configured plan catalog entry."""

    __tablename__ = "plans"
    __table_args__ = (
        CheckConstraint(
            "code ~ '^[A-Z][A-Z0-9_]{0,63}$'",
            name="ck_plans_code_format",
        ),
        CheckConstraint(
            "char_length(btrim(display_name)) > 0",
            name="ck_plans_display_name_not_blank",
        ),
        CheckConstraint("sort_order >= 0", name="ck_plans_sort_order_non_negative"),
        UniqueConstraint("code", name="uq_plans_code"),
        Index("ix_plans_catalog", "is_visible", "is_active", "sort_order"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    is_visible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class PlanEntitlementRecord(Base):
    """Typed semantic capability attached to one global plan."""

    __tablename__ = "plan_entitlements"
    __table_args__ = (
        CheckConstraint(
            "key ~ '^[a-z][a-z0-9_.-]{0,127}$'",
            name="ck_plan_entitlements_key_format",
        ),
        CheckConstraint(
            "char_length(btrim(display_name)) > 0",
            name="ck_plan_entitlements_display_name_not_blank",
        ),
        CheckConstraint(
            "value_type IN ('BOOLEAN', 'LIMIT')",
            name="ck_plan_entitlements_value_type",
        ),
        CheckConstraint(
            "(value_type = 'BOOLEAN' AND boolean_value IS NOT NULL AND limit_value IS NULL) "
            "OR (value_type = 'LIMIT' AND boolean_value IS NULL AND limit_value IS NOT NULL)",
            name="ck_plan_entitlements_typed_value",
        ),
        CheckConstraint(
            "limit_value IS NULL OR limit_value >= 0",
            name="ck_plan_entitlements_limit_non_negative",
        ),
        CheckConstraint(
            "sort_order >= 0",
            name="ck_plan_entitlements_sort_order_non_negative",
        ),
        UniqueConstraint("plan_id", "key", name="uq_plan_entitlements_plan_id_key"),
        Index("ix_plan_entitlements_plan_order", "plan_id", "sort_order", "key"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    plan_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("plans.id"), nullable=False
    )
    key: Mapped[str] = mapped_column(String(128), nullable=False)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)
    value_type: Mapped[EntitlementValueType] = mapped_column(
        Enum(EntitlementValueType, native_enum=False, create_constraint=False, length=16),
        nullable=False,
    )
    boolean_value: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    limit_value: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    is_visible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class BusinessSubscriptionRecord(Base):
    """Current SaaS plan assignment, scoped to exactly one Business."""

    __tablename__ = "business_subscriptions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE')",
            name="ck_business_subscriptions_status",
        ),
        UniqueConstraint("business_id", name="uq_business_subscriptions_business_id"),
        Index("ix_business_subscriptions_business_status", "business_id", "status"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    plan_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("plans.id"), nullable=False
    )
    status: Mapped[SubscriptionStatus] = mapped_column(
        Enum(SubscriptionStatus, native_enum=False, create_constraint=False, length=16),
        nullable=False,
        default=SubscriptionStatus.ACTIVE,
        server_default=SubscriptionStatus.ACTIVE.value,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )
