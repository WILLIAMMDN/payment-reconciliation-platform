"""SQLAlchemy implementation of register persistence."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.registers.application.ports import RegisterRepository
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.infrastructure.models import RegisterRecord


class SqlAlchemyRegisterRepository(RegisterRepository):
    """PostgreSQL-backed register persistence scoped by business."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, register: Register) -> Register:
        record = RegisterRecord.from_entity(register)
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def get_by_id(self, business_id: UUID, register_id: UUID) -> Register | None:
        statement = select(RegisterRecord).where(
            RegisterRecord.business_id == business_id,
            RegisterRecord.id == register_id,
        )
        result = await self._session.scalars(statement)
        record = result.one_or_none()
        return record.to_entity() if record is not None else None

    async def get_by_code(self, business_id: UUID, code: str) -> Register | None:
        statement = select(RegisterRecord).where(
            RegisterRecord.business_id == business_id,
            RegisterRecord.code == code,
        )
        result = await self._session.scalars(statement)
        record = result.one_or_none()
        return record.to_entity() if record is not None else None

    async def list_by_business_id(
        self,
        business_id: UUID,
        branch_id: UUID | None = None,
    ) -> Sequence[Register]:
        statement = select(RegisterRecord).where(RegisterRecord.business_id == business_id)
        if branch_id is not None:
            statement = statement.where(RegisterRecord.branch_id == branch_id)
        statement = statement.order_by(RegisterRecord.created_at.asc())
        result = await self._session.scalars(statement)
        return [record.to_entity() for record in result.all()]

    async def branch_exists_in_business(self, business_id: UUID, branch_id: UUID) -> bool:
        statement = select(BranchRecord.id).where(
            BranchRecord.business_id == business_id,
            BranchRecord.id == branch_id,
        )
        result = await self._session.scalar(statement)
        return result is not None
