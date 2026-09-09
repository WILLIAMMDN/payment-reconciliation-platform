"""Transactional CashMovement creation and reversal commands."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.domain.errors import PermissionDeniedError
from recon_api.modules.cash_movements.domain.entities import CashMovement
from recon_api.modules.cash_movements.domain.enums import CashMovementType
from recon_api.modules.cash_movements.domain.errors import (
    CashMovementNotFoundError,
    CashMovementNotReversibleError,
)
from recon_api.modules.cash_movements.infrastructure.repositories import (
    SqlAlchemyCashMovementRepository,
)
from recon_api.modules.closing.infrastructure.repositories import (
    SqlAlchemyCashPositionRepository,
)
from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    lock_open_shift,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import (
    CurrencyMismatchError,
    InvalidMoneyError,
)
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


def movement_response(movement: CashMovement) -> dict[str, Any]:
    """Build the canonical JSON-compatible CashMovement body."""
    return {
        "id": str(movement.id),
        "business_id": str(movement.business_id),
        "shift_id": str(movement.shift_id),
        "type": movement.type.value,
        "amount": f"{movement.amount:.2f}",
        "currency": movement.currency,
        "reason": movement.reason,
        "reverses_cash_movement_id": (
            str(movement.reverses_cash_movement_id)
            if movement.reverses_cash_movement_id is not None
            else None
        ),
        "created_by_user_id": str(movement.created_by_user_id),
        "occurred_at": movement.occurred_at.isoformat().replace("+00:00", "Z"),
        "created_at": movement.created_at.isoformat().replace("+00:00", "Z"),
    }


class CreateCashMovement:
    """Record an explainable independent drawer fact under a locked Shift."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business: Business,
        role: BusinessRole,
        actor_user_id: UUID,
        shift_id: UUID,
        movement_type: CashMovementType,
        amount: Decimal,
        currency: str,
        reason: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business.id,
            key=idempotency_key,
            command_name="CREATE_CASH_MOVEMENT",
            target_id=str(shift_id),
            actor_user_id=actor_user_id,
            payload={
                "shift_id": str(shift_id),
                "type": movement_type.value,
                "amount": f"{amount:.2f}",
                "currency": currency,
                "reason": reason,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        shift = await lock_open_shift(self._session, business=business, shift_id=shift_id)
        if role is BusinessRole.WORKER and shift.opened_by_user_id != actor_user_id:
            raise PermissionDeniedError(action="create_cash_movement", role=role.value)
        if currency != shift.currency or currency != business.currency:
            raise CurrencyMismatchError
        if amount <= Decimal("0.00"):
            raise InvalidMoneyError("Cash movement amount must be greater than 0.00.")

        if movement_type in (CashMovementType.PAYOUT, CashMovementType.CASH_DROP):
            position = await SqlAlchemyCashPositionRepository(self._session).calculate(
                shift,
                calculated_at=datetime.now(UTC),
            )
            if position.expected_cash - amount < Decimal("0.00"):
                raise InvalidMoneyError("The cash movement would make expected cash negative.")

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}
        now = datetime.now(UTC)
        movement = await SqlAlchemyCashMovementRepository(self._session).create(
            CashMovement(
                id=uuid4(),
                business_id=business.id,
                shift_id=shift.id,
                type=movement_type,
                amount=amount,
                currency=currency,
                reason=reason,
                reverses_cash_movement_id=None,
                created_by_user_id=actor_user_id,
                occurred_at=now,
                created_at=now,
            )
        )
        body = movement_response(movement)
        await record_financial_event(
            self._session,
            business_id=business.id,
            actor_user_id=actor_user_id,
            entity_type="CashMovement",
            entity_id=movement.id,
            action="CASH_MOVEMENT_CREATED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="CashMovement",
            result_entity_id=movement.id,
        )
        return body


class ReverseCashMovement:
    """Append one exact linked compensation without changing its target."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business: Business,
        actor_user_id: UUID,
        movement_id: UUID,
        reason: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business.id,
            key=idempotency_key,
            command_name="REVERSE_CASH_MOVEMENT",
            target_id=str(movement_id),
            actor_user_id=actor_user_id,
            payload={"movement_id": str(movement_id), "reason": reason},
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        repository = SqlAlchemyCashMovementRepository(self._session)
        target = await repository.get_by_id(business.id, movement_id)
        if target is None:
            raise CashMovementNotFoundError(movement_id)
        shift = await self._session.scalar(
            select(ShiftRecord)
            .where(
                ShiftRecord.id == target.shift_id,
                ShiftRecord.business_id == business.id,
            )
            .with_for_update()
        )
        if shift is None:
            raise CashMovementNotFoundError(movement_id)
        if shift.status != ShiftStatus.OPEN.value or shift.currency != business.currency:
            raise CashMovementNotReversibleError
        target = await repository.get_by_id(business.id, movement_id, for_update=True)
        if target is None:
            raise CashMovementNotFoundError(movement_id)
        if target.type is CashMovementType.REVERSAL or await repository.has_reversal(
            business.id, movement_id
        ):
            raise CashMovementNotReversibleError

        if target.type is CashMovementType.CASH_IN:
            position = await SqlAlchemyCashPositionRepository(self._session).calculate(
                shift,
                calculated_at=datetime.now(UTC),
            )
            if position.expected_cash - target.amount < Decimal("0.00"):
                raise InvalidMoneyError("The cash movement would make expected cash negative.")

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}
        now = datetime.now(UTC)
        reversal = await repository.create(
            CashMovement(
                id=uuid4(),
                business_id=business.id,
                shift_id=target.shift_id,
                type=CashMovementType.REVERSAL,
                amount=target.amount,
                currency=target.currency,
                reason=reason,
                reverses_cash_movement_id=target.id,
                created_by_user_id=actor_user_id,
                occurred_at=now,
                created_at=now,
            )
        )
        body = movement_response(reversal)
        await record_financial_event(
            self._session,
            business_id=business.id,
            actor_user_id=actor_user_id,
            entity_type="CashMovement",
            entity_id=reversal.id,
            action="CASH_MOVEMENT_REVERSED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="CashMovement",
            result_entity_id=reversal.id,
        )
        return body
