"""SQLAlchemy implementation of branch persistence."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.branches.application.ports import BranchRepository
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.infrastructure.models import RegisterRecord


class SqlAlchemyBranchRepository(BranchRepository):
    """PostgreSQL-backed branch persistence scoped by business."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, branch: Branch) -> Branch:
        record = BranchRecord.from_entity(branch)
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def update(self, branch: Branch) -> Branch:
        record = await self._session.get(BranchRecord, branch.id)
        if record is None:
            return branch
        record.name = branch.name
        record.address_text = branch.address_text
        record.status = branch.status.value
        record.updated_at = branch.updated_at
        await self._session.flush()
        return record.to_entity()

    async def get_for_update(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        record = await self._session.scalar(
            select(BranchRecord)
            .where(BranchRecord.business_id == business_id, BranchRecord.id == branch_id)
            .with_for_update()
        )
        return record.to_entity() if record is not None else None

    async def get_by_id(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        statement = select(BranchRecord).where(
            BranchRecord.business_id == business_id,
            BranchRecord.id == branch_id,
        )
        result = await self._session.scalars(statement)
        record = result.one_or_none()
        return record.to_entity() if record is not None else None

    async def list_by_business_id(self, business_id: UUID) -> Sequence[Branch]:
        statement = (
            select(BranchRecord)
            .where(BranchRecord.business_id == business_id)
            .order_by(BranchRecord.created_at.asc())
        )
        result = await self._session.scalars(statement)
        return [record.to_entity() for record in result.all()]

    async def has_active_registers(self, business_id: UUID, branch_id: UUID) -> bool:
        register_id = await self._session.scalar(
            select(RegisterRecord.id)
            .where(
                RegisterRecord.business_id == business_id,
                RegisterRecord.branch_id == branch_id,
                RegisterRecord.status == RegisterStatus.ACTIVE.value,
            )
            .limit(1)
        )
        return register_id is not None
