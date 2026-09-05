"""SQLAlchemy persistence models owned by the branches module."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus
from recon_api.modules.businesses.infrastructure.models import BusinessRecord  # noqa: F401


class BranchRecord(Base):
    """Persistent operational branch belonging to one business."""

    __tablename__ = "branches"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) > 0", name="ck_branches_name_not_blank"),
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_branches_status"),
        UniqueConstraint("id", "business_id", name="uq_branches_id_business_id"),
        Index("ix_branches_business_id", "business_id"),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    address_text: Mapped[str | None] = mapped_column(String(500), nullable=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default="ACTIVE", server_default="ACTIVE"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    def to_entity(self) -> Branch:
        return Branch(
            id=self.id,
            business_id=self.business_id,
            name=self.name,
            address_text=self.address_text,
            status=BranchStatus(self.status),
            created_at=self.created_at,
            updated_at=self.updated_at,
        )

    @classmethod
    def from_entity(cls, branch: Branch) -> "BranchRecord":
        return cls(
            id=branch.id,
            business_id=branch.business_id,
            name=branch.name,
            address_text=branch.address_text,
            status=branch.status.value,
            created_at=branch.created_at,
            updated_at=branch.updated_at,
        )
