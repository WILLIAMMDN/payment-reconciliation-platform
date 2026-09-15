"""Register application use cases."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID, uuid4

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.registers.application.ports import RegisterRepository
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.domain.errors import (
    BranchNotFoundInBusinessError,
    BranchNotActiveError,
    RegisterCodeAlreadyExistsError,
    RegisterHasOpenShiftError,
    RegisterNotFoundError,
)


def register_audit_snapshot(register: Register) -> dict[str, object]:
    """Serialize a safe Register snapshot for the append-only audit trail."""
    return {
        "id": str(register.id),
        "business_id": str(register.business_id),
        "branch_id": str(register.branch_id),
        "name": register.name,
        "code": register.code,
        "status": register.status.value,
        "created_at": register.created_at.isoformat(),
        "updated_at": register.updated_at.isoformat(),
    }


class CreateRegister:
    """Create a new cash register within a validated branch and business."""

    def __init__(self, repository: RegisterRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        branch_id: UUID,
        name: str,
        code: str,
    ) -> Register:
        trimmed_name = name.strip()
        if not trimmed_name:
            raise ValueError("Register name cannot be blank.")

        trimmed_code = code.strip().upper()
        if not trimmed_code:
            raise ValueError("Register code cannot be blank.")

        # Invariant: Branch must exist and belong to the same business
        branch_exists = await self._repository.branch_exists_in_business(
            business_id=business_id,
            branch_id=branch_id,
        )
        if not branch_exists:
            raise BranchNotFoundInBusinessError(branch_id)
        if not await self._repository.branch_is_active(business_id, branch_id):
            raise BranchNotActiveError(branch_id)

        # Invariant: Register code must be unique within the business
        existing = await self._repository.get_by_code(
            business_id=business_id,
            code=trimmed_code,
        )
        if existing is not None:
            raise RegisterCodeAlreadyExistsError(trimmed_code)

        now = datetime.now(UTC)
        register = Register(
            id=uuid4(),
            business_id=business_id,
            branch_id=branch_id,
            name=trimmed_name,
            code=trimmed_code,
            status=RegisterStatus.ACTIVE,
            created_at=now,
            updated_at=now,
        )
        persisted = await self._repository.create(register)
        await self._audit_writer.append(
            AuditEvent(
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="Register",
                entity_id=persisted.id,
                action="REGISTER_CREATED",
                occurred_at=now,
                request_id=request_id,
                before=None,
                after=register_audit_snapshot(persisted),
            )
        )
        return persisted


class ListRegisters:
    """List registers belonging to the active business, optionally filtered by branch."""

    def __init__(self, repository: RegisterRepository) -> None:
        self._repository = repository

    async def execute(
        self,
        *,
        business_id: UUID,
        branch_id: UUID | None = None,
    ) -> Sequence[Register]:
        return await self._repository.list_by_business_id(
            business_id=business_id,
            branch_id=branch_id,
        )


class GetRegister:
    """Retrieve one register by ID within the active business context."""

    def __init__(self, repository: RegisterRepository) -> None:
        self._repository = repository

    async def execute(self, *, business_id: UUID, register_id: UUID) -> Register:
        register = await self._repository.get_by_id(
            business_id=business_id,
            register_id=register_id,
        )
        if register is None:
            raise RegisterNotFoundError(register_id)
        return register


class UpdateRegister:
    """Update audited Register labels while preserving its Branch identity."""

    def __init__(self, repository: RegisterRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        register_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        name: str | None,
        code: str | None,
    ) -> Register:
        current = await self._repository.get_for_update(business_id, register_id)
        if current is None:
            raise RegisterNotFoundError(register_id)

        next_name = current.name if name is None else name.strip()
        next_code = current.code if code is None else code.strip().upper()
        if not next_name:
            raise ValueError("Register name cannot be blank.")
        if not next_code:
            raise ValueError("Register code cannot be blank.")
        if next_code != current.code:
            existing = await self._repository.get_by_code(business_id, next_code)
            if existing is not None:
                raise RegisterCodeAlreadyExistsError(next_code)

        updated = replace(
            current,
            name=next_name,
            code=next_code,
            updated_at=datetime.now(UTC),
        )
        return await _persist_register_change(
            repository=self._repository,
            audit_writer=self._audit_writer,
            current=current,
            updated=updated,
            actor_user_id=actor_user_id,
            request_id=request_id,
            action="REGISTER_UPDATED",
        )


class ChangeRegisterStatus:
    """Apply the explicit ACTIVE/INACTIVE Register lifecycle transition."""

    def __init__(self, repository: RegisterRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        register_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        target_status: RegisterStatus,
    ) -> Register:
        current = await self._repository.get_for_update(business_id, register_id)
        if current is None:
            raise RegisterNotFoundError(register_id)
        if current.status == target_status:
            return current
        if target_status == RegisterStatus.INACTIVE and await self._repository.has_open_shift(
            business_id, register_id
        ):
            raise RegisterHasOpenShiftError(register_id)
        if target_status == RegisterStatus.ACTIVE and not await self._repository.branch_is_active(
            business_id, current.branch_id
        ):
            raise BranchNotActiveError(current.branch_id)

        updated = replace(current, status=target_status, updated_at=datetime.now(UTC))
        action = (
            "REGISTER_ACTIVATED"
            if target_status == RegisterStatus.ACTIVE
            else "REGISTER_DEACTIVATED"
        )
        return await _persist_register_change(
            repository=self._repository,
            audit_writer=self._audit_writer,
            current=current,
            updated=updated,
            actor_user_id=actor_user_id,
            request_id=request_id,
            action=action,
        )


async def _persist_register_change(
    *,
    repository: RegisterRepository,
    audit_writer: AuditWriter,
    current: Register,
    updated: Register,
    actor_user_id: UUID,
    request_id: str,
    action: str,
) -> Register:
    if current == updated:
        return current
    persisted = await repository.update(updated)
    await audit_writer.append(
        AuditEvent(
            business_id=current.business_id,
            actor_user_id=actor_user_id,
            entity_type="Register",
            entity_id=current.id,
            action=action,
            occurred_at=persisted.updated_at,
            request_id=request_id,
            before=register_audit_snapshot(current),
            after=register_audit_snapshot(persisted),
        )
    )
    return persisted
