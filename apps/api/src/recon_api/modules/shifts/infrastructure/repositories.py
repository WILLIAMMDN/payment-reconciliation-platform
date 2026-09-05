"""SQLAlchemy implementation of shift persistence."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.application.ports import ShiftRepository
from recon_api.modules.shifts.domain.entities import Shift
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import ActiveShiftAlreadyExistsError
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


class SqlAlchemyShiftRepository(ShiftRepository):
    """PostgreSQL-backed shift persistence with active shift concurrency protection."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, shift: Shift) -> Shift:
        record = ShiftRecord.from_entity(shift)
        self._session.add(record)
        try:
            await self._session.flush()
        except IntegrityError as exc:
            # Check if failure was caused by the active shift unique constraint
            if "uq_shifts_active_per_register" in str(exc.orig):
                raise ActiveShiftAlreadyExistsError(shift.register_id) from exc
            raise
        return record.to_entity()

    async def get_by_id(self, business_id: UUID, shift_id: UUID) -> Shift | None:
        statement = select(ShiftRecord).where(
            ShiftRecord.business_id == business_id,
            ShiftRecord.id == shift_id,
        )
        result = await self._session.scalars(statement)
        record = result.one_or_none()
        return record.to_entity() if record is not None else None

    async def get_active_by_register_id(
        self,
        business_id: UUID,
        register_id: UUID,
    ) -> Shift | None:
        statement = select(ShiftRecord).where(
            ShiftRecord.business_id == business_id,
            ShiftRecord.register_id == register_id,
            ShiftRecord.status == ShiftStatus.OPEN.value,
        )
        result = await self._session.scalars(statement)
        record = result.one_or_none()
        return record.to_entity() if record is not None else None

    async def register_exists_in_business(self, business_id: UUID, register_id: UUID) -> bool:
        statement = select(RegisterRecord.id).where(
            RegisterRecord.business_id == business_id,
            RegisterRecord.id == register_id,
        )
        result = await self._session.scalar(statement)
        return result is not None
