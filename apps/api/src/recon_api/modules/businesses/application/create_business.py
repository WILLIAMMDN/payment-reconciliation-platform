"""Atomic authenticated-business bootstrap with actor-scoped idempotency."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.core.database.boundary import Database
from recon_api.modules.businesses.domain.enums import (
    BusinessOperatingMode,
    BusinessRole,
    BusinessWorkflowMode,
    MembershipStatus,
)
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.application.service import complete_command
from recon_api.modules.financial_controls.domain.errors import (
    IdempotencyConflictError,
    IdempotencyStateError,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)

_COMMAND_NAME = "CREATE_BUSINESS"


class _ConcurrentBootstrap(Exception):
    """Signal that another transaction won the actor/key claim."""


@dataclass(frozen=True, slots=True)
class CreateBusinessCommand:
    """Canonical validated inputs for one onboarding bootstrap."""

    actor_user_id: UUID
    idempotency_key: str
    name: str
    operating_mode: BusinessOperatingMode
    workflow_mode: BusinessWorkflowMode
    currency: str
    timezone: str
    request_id: str

    @property
    def request_hash(self) -> str:
        payload = {
            "currency": self.currency,
            "name": self.name,
            "operating_mode": self.operating_mode.value,
            "timezone": self.timezone,
        }
        # Preserve replay identity for pre-Capture-V2 FULL business commands.
        if self.workflow_mode is not BusinessWorkflowMode.FULL:
            payload["workflow_mode"] = self.workflow_mode.value
        canonical = {
            "actor_user_id": str(self.actor_user_id),
            "command_name": _COMMAND_NAME,
            "payload": payload,
        }
        encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
        return hashlib.sha256(encoded).hexdigest()


class CreateBusiness:
    """Create Business, OWNER membership, audit, outbox, and replay in one transaction."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def execute(self, command: CreateBusinessCommand) -> dict[str, Any]:
        try:
            async with self._database.transaction() as session:
                existing = await self._find_existing(session, command)
                if existing is not None:
                    return self._validate_replay(existing, command)
                return await self._create(session, command)
        except _ConcurrentBootstrap as exc:
            async with self._database.transaction() as session:
                existing = await self._find_existing(session, command)
                if existing is None:
                    raise IdempotencyStateError from exc
                return self._validate_replay(existing, command)

    @staticmethod
    async def _find_existing(
        session: AsyncSession,
        command: CreateBusinessCommand,
    ) -> IdempotencyKeyRecord | None:
        statement = select(IdempotencyKeyRecord).where(
            IdempotencyKeyRecord.actor_user_id == command.actor_user_id,
            IdempotencyKeyRecord.key == command.idempotency_key,
            IdempotencyKeyRecord.command_name == _COMMAND_NAME,
        )
        result = await session.scalars(statement)
        return result.one_or_none()

    @staticmethod
    def _validate_replay(
        record: IdempotencyKeyRecord,
        command: CreateBusinessCommand,
    ) -> dict[str, Any]:
        if record.request_hash != command.request_hash:
            raise IdempotencyConflictError
        if record.response_status != 201 or record.response_body is None:
            raise IdempotencyStateError
        body = dict(record.response_body)
        body.setdefault("workflow_mode", BusinessWorkflowMode.FULL.value)
        return body

    @staticmethod
    async def _create(
        session: AsyncSession,
        command: CreateBusinessCommand,
    ) -> dict[str, Any]:
        business = BusinessRecord(
            id=uuid4(),
            name=command.name,
            operating_mode=command.operating_mode,
            workflow_mode=command.workflow_mode,
            currency=command.currency,
            timezone=command.timezone,
        )
        session.add(business)
        await session.flush()

        idempotency_id = uuid4()
        claimed_id = await session.scalar(
            insert(IdempotencyKeyRecord)
            .values(
                id=idempotency_id,
                business_id=business.id,
                key=command.idempotency_key,
                command_name=_COMMAND_NAME,
                target_id=str(business.id),
                request_hash=command.request_hash,
                actor_user_id=command.actor_user_id,
            )
            .on_conflict_do_nothing(
                index_elements=["actor_user_id", "key"],
                index_where=text("command_name = 'CREATE_BUSINESS'"),
            )
            .returning(IdempotencyKeyRecord.id)
        )
        if claimed_id is None:
            raise _ConcurrentBootstrap

        membership = MembershipRecord(
            business_id=business.id,
            user_id=command.actor_user_id,
            role=BusinessRole.OWNER,
            status=MembershipStatus.ACTIVE,
        )
        session.add(membership)

        occurred_at = datetime.now(UTC)
        event_payload: dict[str, object] = {
            "business_id": str(business.id),
            "owner_user_id": str(command.actor_user_id),
            "operating_mode": command.operating_mode.value,
            "workflow_mode": command.workflow_mode.value,
        }
        session.add_all(
            [
                AuditEventRecord(
                    business_id=business.id,
                    actor_user_id=command.actor_user_id,
                    entity_type="Business",
                    entity_id=business.id,
                    action="BUSINESS_CREATED",
                    occurred_at=occurred_at,
                    request_id=command.request_id,
                    before_json=None,
                    after_json=event_payload,
                ),
                OutboxEventRecord(
                    business_id=business.id,
                    event_type="business.created",
                    aggregate_type="Business",
                    aggregate_id=business.id,
                    payload=event_payload,
                    occurred_at=occurred_at,
                ),
            ]
        )
        await session.flush()

        response_body: dict[str, Any] = {
            "id": str(business.id),
            "name": business.name,
            "currency": business.currency,
            "timezone": business.timezone,
            "operating_mode": business.operating_mode.value,
            "workflow_mode": business.workflow_mode.value,
            "role": BusinessRole.OWNER.value,
            "created_at": business.created_at.isoformat(),
            "updated_at": business.updated_at.isoformat(),
        }
        await complete_command(
            session,
            record_id=idempotency_id,
            response_status=201,
            response_body=response_body,
            result_entity_type="Business",
            result_entity_id=business.id,
        )
        await session.flush()
        return response_body
