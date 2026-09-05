"""SQLAlchemy persistence models owned by the registers module."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.branches.infrastructure.models import BranchRecord  # noqa: F401
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus


class RegisterRecord(Base):
    """Persistent cash register belonging to a branch and business."""

    __tablename__ = "registers"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="ck_registers_name_not_blank"),
        CheckConstraint("char_length(btrim(code)) > 0", name="ck_registers_code_not_blank"),
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_registers_status"),
        UniqueConstraint("business_id", "code", name="uq_registers_business_id_code"),
        UniqueConstraint("id", "business_id", name="uq_registers_id_business_id"),
        ForeignKeyConstraint(
            ["branch_id", "business_id"],
            ["branches.id", "branches.business_id"],
            name="fk_registers_branch_business",
        ),
        Index("ix_registers_business_id", "business_id"),
        Index("ix_registers_branch_id", "branch_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    branch_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("branches.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="ACTIVE", server_default="ACTIVE"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    def to_entity(self) -> Register:
        return Register(
            id=self.id,
            business_id=self.business_id,
            branch_id=self.branch_id,
            name=self.name,
            code=self.code,
            status=RegisterStatus(self.status),
            created_at=self.created_at,
            updated_at=self.updated_at,
        )

    @classmethod
    def from_entity(cls, register: Register) -> "RegisterRecord":
        return cls(
            id=register.id,
            business_id=register.business_id,
            branch_id=register.branch_id,
            name=register.name,
            code=register.code,
            status=register.status.value,
            created_at=register.created_at,
            updated_at=register.updated_at,
        )
