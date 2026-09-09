"""Cash position queries and transactional Shift close command."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.domain.errors import PermissionDeniedError
from recon_api.modules.closing.domain.entities import CashClose, CashPosition, reconciliation_result
from recon_api.modules.closing.domain.errors import CashCloseNotFoundError, ShiftAlreadyClosedError
from recon_api.modules.closing.infrastructure.repositories import (
    SqlAlchemyCashCloseRepository,
    SqlAlchemyCashPositionRepository,
)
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
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import ShiftNotFoundError
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

ZERO = Decimal("0.00")


def _timestamp(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


def cash_position_response(position: CashPosition) -> dict[str, Any]:
    """Build the canonical recalculable CashPosition body."""
    return {
        "shift_id": str(position.shift_id),
        "currency": position.currency,
        "opening_cash": f"{position.opening_cash:.2f}",
        "cash_payments": f"{position.cash_payments:.2f}",
        "cash_in": f"{position.cash_in:.2f}",
        "payout": f"{position.payout:.2f}",
        "cash_drop": f"{position.cash_drop:.2f}",
        "reversals": {
            "cash_in": f"{position.reversals.cash_in:.2f}",
            "payout": f"{position.reversals.payout:.2f}",
            "cash_drop": f"{position.reversals.cash_drop:.2f}",
        },
        "expected_cash": f"{position.expected_cash:.2f}",
        "calculated_at": _timestamp(position.calculated_at),
    }


def cash_close_response(close: CashClose) -> dict[str, Any]:
    """Build the exact immutable response stored for idempotency replay."""
    return {
        "id": str(close.id),
        "business_id": str(close.business_id),
        "shift_id": str(close.shift_id),
        "currency": close.currency,
        "opening_cash": f"{close.opening_cash:.2f}",
        "cash_payments": f"{close.cash_payments:.2f}",
        "net_cash_in": f"{close.net_cash_in:.2f}",
        "net_payouts": f"{close.net_payouts:.2f}",
        "net_cash_drops": f"{close.net_cash_drops:.2f}",
        "cash_refunds": f"{close.cash_refunds:.2f}",
        "expected_cash": f"{close.expected_cash:.2f}",
        "observed_cash": f"{close.observed_cash:.2f}",
        "difference_amount": f"{close.difference_amount:.2f}",
        "status": close.status.value,
        "closed_by_user_id": str(close.closed_by_user_id),
        "closed_at": _timestamp(close.closed_at),
    }


async def _lock_shift(
    session: AsyncSession,
    *,
    business_id: UUID,
    shift_id: UUID,
    read: bool = False,
) -> ShiftRecord:
    statement = (
        select(ShiftRecord)
        .where(ShiftRecord.business_id == business_id, ShiftRecord.id == shift_id)
        .with_for_update(read=read)
    )
    shift = await session.scalar(statement)
    if shift is None:
        raise ShiftNotFoundError(shift_id)
    return shift


class GetCashPosition:
    """Derive a stable position for an open Shift without storing a total."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(self, *, business: Business, shift_id: UUID) -> CashPosition:
        shift = await _lock_shift(
            self._session,
            business_id=business.id,
            shift_id=shift_id,
            read=True,
        )
        if shift.status != ShiftStatus.OPEN.value:
            raise ShiftNotOpenError
        if shift.currency != business.currency:
            raise CurrencyMismatchError
        return await SqlAlchemyCashPositionRepository(self._session).calculate(
            shift,
            calculated_at=datetime.now(UTC),
        )


class CloseShift:
    """Persist the close snapshot and Shift transition in one transaction."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business: Business,
        role: BusinessRole,
        actor_user_id: UUID,
        shift_id: UUID,
        observed_cash: Decimal,
        currency: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business.id,
            key=idempotency_key,
            command_name="CLOSE_SHIFT",
            target_id=str(shift_id),
            actor_user_id=actor_user_id,
            payload={
                "shift_id": str(shift_id),
                "observed_cash": f"{observed_cash:.2f}",
                "currency": currency,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        shift = await _lock_shift(
            self._session,
            business_id=business.id,
            shift_id=shift_id,
        )

        # A duplicate may have waited on the Shift lock while the winner committed.
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}
        if shift.status == ShiftStatus.CLOSED.value:
            raise ShiftAlreadyClosedError
        if shift.status != ShiftStatus.OPEN.value:
            raise ShiftNotOpenError
        if role is BusinessRole.WORKER and shift.opened_by_user_id != actor_user_id:
            raise PermissionDeniedError(action="close_shift", role=role.value)
        if currency != business.currency or currency != shift.currency:
            raise CurrencyMismatchError
        if observed_cash < ZERO:
            raise InvalidMoneyError("Observed cash cannot be negative.")

        now = datetime.now(UTC)
        position = await SqlAlchemyCashPositionRepository(self._session).calculate(
            shift,
            calculated_at=now,
        )
        difference, close_status = reconciliation_result(
            observed_cash=observed_cash,
            expected_cash=position.expected_cash,
        )
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        close = await SqlAlchemyCashCloseRepository(self._session).create(
            CashClose(
                id=uuid4(),
                business_id=business.id,
                shift_id=shift.id,
                currency=shift.currency,
                opening_cash=position.opening_cash,
                cash_payments=position.cash_payments,
                net_cash_in=position.net_cash_in,
                net_payouts=position.net_payouts,
                net_cash_drops=position.net_cash_drops,
                cash_refunds=ZERO,
                expected_cash=position.expected_cash,
                observed_cash=observed_cash,
                difference_amount=difference,
                status=close_status,
                closed_by_user_id=actor_user_id,
                closed_at=now,
                created_at=now,
            )
        )
        body = cash_close_response(close)
        await record_financial_event(
            self._session,
            business_id=business.id,
            actor_user_id=actor_user_id,
            entity_type="CashClose",
            entity_id=close.id,
            action="CASH_CLOSE_COMPLETED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="CashClose",
            result_entity_id=close.id,
        )
        shift.status = ShiftStatus.CLOSED.value
        shift.closed_by_user_id = actor_user_id
        shift.closed_at = now
        shift.updated_at = now
        await self._session.flush()
        return body


class GetCashClose:
    """Return the official persisted snapshot without recalculation."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(self, *, business_id: UUID, shift_id: UUID) -> CashClose:
        close = await SqlAlchemyCashCloseRepository(self._session).get_by_shift(
            business_id,
            shift_id,
        )
        if close is None:
            raise CashCloseNotFoundError
        return close
