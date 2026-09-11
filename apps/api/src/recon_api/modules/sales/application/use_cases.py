"""Transactional Sale commands and tenant-scoped reads."""

from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.branches.domain.errors import BranchNotFoundError
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import (
    CurrencyMismatchError,
    InvalidMoneyError,
    ShiftNotOpenError,
)
from recon_api.modules.registers.domain.errors import RegisterNotFoundError
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.domain.entities import Sale
from recon_api.modules.sales.domain.enums import SaleStatus
from recon_api.modules.sales.domain.errors import SaleNotFoundError
from recon_api.modules.sales.infrastructure.repositories import SqlAlchemySaleRepository
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import ShiftNotFoundError
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


def sale_response(sale: Sale) -> dict[str, Any]:
    """Build the canonical JSON-compatible immutable Sale body."""
    return {
        "id": str(sale.id),
        "business_id": str(sale.business_id),
        "branch_id": str(sale.branch_id),
        "register_id": str(sale.register_id),
        "shift_id": str(sale.shift_id),
        "created_by_user_id": str(sale.created_by_user_id),
        "sale_number": sale.sale_number,
        "total_amount": f"{sale.total_amount:.2f}",
        "currency": sale.currency,
        "status": sale.status.value,
        "occurred_at": sale.occurred_at.isoformat().replace("+00:00", "Z"),
        "created_at": sale.created_at.isoformat().replace("+00:00", "Z"),
    }


class CreateSale:
    """Record a Sale under an open, locked Shift."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        branch_id: UUID,
        register_id: UUID,
        shift_id: UUID,
        sale_number: str,
        total_amount: Decimal,
        currency: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="CREATE_SALE",
            target_id=str(shift_id),
            actor_user_id=actor_user_id,
            payload={
                "branch_id": str(branch_id),
                "register_id": str(register_id),
                "shift_id": str(shift_id),
                "sale_number": sale_number,
                "total_amount": f"{total_amount:.2f}",
                "currency": currency,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        shift = await self._session.scalar(
            select(ShiftRecord)
            .where(ShiftRecord.business_id == business_id, ShiftRecord.id == shift_id)
            .with_for_update()
        )
        if shift is None or shift.register_id != register_id:
            raise ShiftNotFoundError(shift_id)
        if shift.status != ShiftStatus.OPEN.value:
            raise ShiftNotOpenError

        branch = await self._session.scalar(
            select(BranchRecord).where(
                BranchRecord.business_id == business_id,
                BranchRecord.id == branch_id,
            )
        )
        if branch is None:
            raise BranchNotFoundError(branch_id)
        register = await self._session.scalar(
            select(RegisterRecord).where(
                RegisterRecord.business_id == business_id,
                RegisterRecord.id == register_id,
                RegisterRecord.branch_id == branch_id,
            )
        )
        if register is None:
            raise RegisterNotFoundError(register_id)
        if currency != business_currency or currency != shift.currency:
            raise CurrencyMismatchError
        if total_amount <= Decimal("0.00"):
            raise InvalidMoneyError("Sale total_amount must be greater than 0.00.")

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        now = datetime.now(UTC)
        sale = await SqlAlchemySaleRepository(self._session).create(
            Sale(
                id=uuid4(),
                business_id=business_id,
                branch_id=branch_id,
                register_id=register_id,
                shift_id=shift_id,
                created_by_user_id=actor_user_id,
                sale_number=sale_number,
                total_amount=total_amount,
                currency=currency,
                status=SaleStatus.RECORDED,
                occurred_at=now,
                created_at=now,
            )
        )
        body = sale_response(sale)
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="Sale",
            entity_id=sale.id,
            action="SALE_CREATED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="Sale",
            result_entity_id=sale.id,
        )
        return body


class GetSale:
    """Read one Sale without leaking cross-business existence."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(self, *, business_id: UUID, sale_id: UUID) -> Sale:
        sale = await SqlAlchemySaleRepository(self._session).get_by_id(business_id, sale_id)
        if sale is None:
            raise SaleNotFoundError(sale_id)
        return sale


class ListSales:
    """Read a bounded operational Sale history inside one Business."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        limit: int,
        offset: int,
    ) -> Sequence[Sale]:
        return await SqlAlchemySaleRepository(self._session).list_by_business_id(
            business_id,
            limit=limit,
            offset=offset,
        )
