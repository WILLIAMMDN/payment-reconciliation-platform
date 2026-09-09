"""Atomic retry, audit, and outbox services for financial mutations."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.financial_controls.domain.errors import (
    CurrencyMismatchError,
    IdempotencyConflictError,
    IdempotencyStateError,
    ShiftNotOpenError,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import ShiftNotFoundError
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


@dataclass(frozen=True, slots=True)
class CommandIdentity:
    """Canonical identity of one actor's financial request."""

    business_id: UUID
    key: str
    command_name: str
    target_id: str
    actor_user_id: UUID
    payload: dict[str, str]

    @property
    def request_hash(self) -> str:
        canonical = {
            "actor_user_id": str(self.actor_user_id),
            "command_name": self.command_name,
            "payload": self.payload,
            "target_id": self.target_id,
        }
        encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
        return hashlib.sha256(encoded).hexdigest()


@dataclass(frozen=True, slots=True)
class IdempotencyDecision:
    """Whether a command owns a new key or must replay a completed response."""

    record_id: UUID
    replay_body: dict[str, Any] | None = None
    replay_status: int | None = None

    @property
    def is_replay(self) -> bool:
        return self.replay_body is not None


async def lock_open_shift(
    session: AsyncSession,
    *,
    business: Business,
    shift_id: UUID,
) -> ShiftRecord:
    """Lock and validate the authoritative Shift row for a financial mutation."""
    shift = await session.scalar(
        select(ShiftRecord)
        .where(
            ShiftRecord.id == shift_id,
            ShiftRecord.business_id == business.id,
        )
        .with_for_update()
    )
    if shift is None:
        raise ShiftNotFoundError(shift_id)
    if shift.status != ShiftStatus.OPEN.value:
        raise ShiftNotOpenError
    if shift.currency != business.currency:
        raise CurrencyMismatchError
    return shift


def _validate_existing(
    record: IdempotencyKeyRecord,
    identity: CommandIdentity,
) -> IdempotencyDecision:
    if (
        record.command_name != identity.command_name
        or record.target_id != identity.target_id
        or record.actor_user_id != identity.actor_user_id
        or record.request_hash != identity.request_hash
    ):
        raise IdempotencyConflictError
    if record.response_status is None or record.response_body is None:
        raise IdempotencyStateError
    return IdempotencyDecision(
        record_id=record.id,
        replay_status=record.response_status,
        replay_body=dict(record.response_body),
    )


async def find_completed_command(
    session: AsyncSession,
    identity: CommandIdentity,
) -> IdempotencyDecision | None:
    """Return a stable completed replay before any Shift-state validation."""
    statement = select(IdempotencyKeyRecord).where(
        IdempotencyKeyRecord.business_id == identity.business_id,
        IdempotencyKeyRecord.key == identity.key,
    )
    record = await session.scalar(statement)
    return _validate_existing(record, identity) if record is not None else None


async def claim_command(
    session: AsyncSession,
    identity: CommandIdentity,
) -> IdempotencyDecision:
    """Atomically claim the business-wide key or replay/conflict after a concurrent winner."""
    record_id = uuid4()
    statement = (
        insert(IdempotencyKeyRecord)
        .values(
            id=record_id,
            business_id=identity.business_id,
            key=identity.key,
            command_name=identity.command_name,
            target_id=identity.target_id,
            request_hash=identity.request_hash,
            actor_user_id=identity.actor_user_id,
        )
        .on_conflict_do_nothing(index_elements=["business_id", "key"])
        .returning(IdempotencyKeyRecord.id)
    )
    inserted_id = await session.scalar(statement)
    if inserted_id is not None:
        return IdempotencyDecision(record_id=inserted_id)

    existing = await session.scalar(
        select(IdempotencyKeyRecord)
        .where(
            IdempotencyKeyRecord.business_id == identity.business_id,
            IdempotencyKeyRecord.key == identity.key,
        )
        .with_for_update()
    )
    if existing is None:
        raise IdempotencyStateError
    return _validate_existing(existing, identity)


async def complete_command(
    session: AsyncSession,
    *,
    record_id: UUID,
    response_status: int,
    response_body: dict[str, Any],
    result_entity_type: str,
    result_entity_id: UUID,
) -> None:
    """Persist the exact successful HTTP result in the mutation transaction."""
    await session.execute(
        update(IdempotencyKeyRecord)
        .where(IdempotencyKeyRecord.id == record_id)
        .values(
            response_status=response_status,
            response_body=response_body,
            result_entity_type=result_entity_type,
            result_entity_id=result_entity_id,
            completed_at=datetime.now(UTC),
        )
    )


async def record_financial_event(
    session: AsyncSession,
    *,
    business_id: UUID,
    actor_user_id: UUID,
    entity_type: str,
    entity_id: UUID,
    action: str,
    occurred_at: datetime,
    request_id: str,
    after: dict[str, Any],
) -> None:
    """Append audit and outbox facts atomically with their aggregate."""
    session.add_all(
        [
            AuditEventRecord(
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type=entity_type,
                entity_id=entity_id,
                action=action,
                occurred_at=occurred_at,
                request_id=request_id,
                before_json=None,
                after_json=after,
            ),
            OutboxEventRecord(
                business_id=business_id,
                event_type=action,
                aggregate_type=entity_type,
                aggregate_id=entity_id,
                payload=after,
                occurred_at=occurred_at,
            ),
        ]
    )
    await session.flush()
