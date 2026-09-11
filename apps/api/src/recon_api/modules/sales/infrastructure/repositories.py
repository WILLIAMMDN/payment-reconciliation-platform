"""PostgreSQL operations owned by the Sale module."""

from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.sales.domain.entities import Sale
from recon_api.modules.sales.domain.errors import SaleNumberConflictError
from recon_api.modules.sales.infrastructure.models import SaleRecord


class SqlAlchemySaleRepository:
    """Tenant-scoped immutable Sale repository."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create(self, sale: Sale) -> Sale:
        record = SaleRecord.from_entity(sale)
        self._session.add(record)
        try:
            await self._session.flush()
        except IntegrityError as exc:
            if "uq_sales_business_id_sale_number" in str(exc.orig):
                raise SaleNumberConflictError from exc
            raise
        return record.to_entity()

    async def get_by_id(self, business_id: UUID, sale_id: UUID) -> Sale | None:
        record = await self._session.scalar(
            select(SaleRecord).where(
                SaleRecord.business_id == business_id,
                SaleRecord.id == sale_id,
            )
        )
        return record.to_entity() if record is not None else None

    async def list_by_business_id(
        self,
        business_id: UUID,
        *,
        limit: int,
        offset: int,
    ) -> Sequence[Sale]:
        """Return a bounded newest-first operational history for one Business."""
        records = await self._session.scalars(
            select(SaleRecord)
            .where(SaleRecord.business_id == business_id)
            .order_by(SaleRecord.occurred_at.desc(), SaleRecord.id.desc())
            .limit(limit)
            .offset(offset)
        )
        return [record.to_entity() for record in records.all()]
