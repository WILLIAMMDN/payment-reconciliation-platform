"""Tenant-scoped persistence operations for CashMovement."""

from uuid import UUID

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.cash_movements.domain.entities import CashMovement
from recon_api.modules.cash_movements.infrastructure.models import CashMovementRecord


class SqlAlchemyCashMovementRepository:
    """Immutable CashMovement repository using a caller-owned transaction."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, movement: CashMovement) -> CashMovement:
        record = CashMovementRecord.from_entity(movement)
        self._session.add(record)
        await self._session.flush()
        return record.to_entity()

    async def get_by_id(
        self,
        business_id: UUID,
        movement_id: UUID,
        *,
        for_update: bool = False,
    ) -> CashMovement | None:
        statement = select(CashMovementRecord).where(
            CashMovementRecord.business_id == business_id,
            CashMovementRecord.id == movement_id,
        )
        if for_update:
            statement = statement.with_for_update()
        record = await self._session.scalar(statement)
        return record.to_entity() if record is not None else None

    async def has_reversal(self, business_id: UUID, movement_id: UUID) -> bool:
        return bool(
            await self._session.scalar(
                select(
                    exists().where(
                        CashMovementRecord.business_id == business_id,
                        CashMovementRecord.reverses_cash_movement_id == movement_id,
                    )
                )
            )
        )
