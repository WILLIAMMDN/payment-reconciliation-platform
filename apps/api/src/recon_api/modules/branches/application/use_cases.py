"""Branch application use cases."""

from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID, uuid4

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.branches.application.ports import BranchRepository
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus
from recon_api.modules.branches.domain.errors import (
    BranchHasActiveRegistersError,
    BranchNotFoundError,
)


def branch_audit_snapshot(branch: Branch) -> dict[str, object]:
    """Serialize a safe Branch snapshot for the append-only audit trail."""
    return {
        "id": str(branch.id),
        "business_id": str(branch.business_id),
        "name": branch.name,
        "address_text": branch.address_text,
        "status": branch.status.value,
        "created_at": branch.created_at.isoformat(),
        "updated_at": branch.updated_at.isoformat(),
    }


class CreateBranch:
    """Create a new operational branch for the active business."""

    def __init__(self, repository: BranchRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        name: str,
        address_text: str | None = None,
    ) -> Branch:
        trimmed_name = name.strip()
        if not trimmed_name:
            raise ValueError("Branch name cannot be blank.")

        now = datetime.now(UTC)
        branch = Branch(
            id=uuid4(),
            business_id=business_id,
            name=trimmed_name,
            address_text=address_text.strip() if address_text else None,
            status=BranchStatus.ACTIVE,
            created_at=now,
            updated_at=now,
        )
        persisted = await self._repository.create(branch)
        await self._audit_writer.append(
            AuditEvent(
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="Branch",
                entity_id=persisted.id,
                action="BRANCH_CREATED",
                occurred_at=now,
                request_id=request_id,
                before=None,
                after=branch_audit_snapshot(persisted),
            )
        )
        return persisted


class ListBranches:
    """List branches belonging to the active business."""

    def __init__(self, repository: BranchRepository) -> None:
        self._repository = repository

    async def execute(self, *, business_id: UUID) -> Sequence[Branch]:
        return await self._repository.list_by_business_id(business_id)


class GetBranch:
    """Retrieve one branch by ID within the active business context."""

    def __init__(self, repository: BranchRepository) -> None:
        self._repository = repository

    async def execute(self, *, business_id: UUID, branch_id: UUID) -> Branch:
        branch = await self._repository.get_by_id(business_id=business_id, branch_id=branch_id)
        if branch is None:
            raise BranchNotFoundError(branch_id)
        return branch


class UpdateBranch:
    """Update audited descriptive Branch fields without changing identity or lifecycle."""

    def __init__(self, repository: BranchRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        branch_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        name: str | None,
        address_text: str | None,
        update_address: bool,
    ) -> Branch:
        current = await self._repository.get_for_update(business_id, branch_id)
        if current is None:
            raise BranchNotFoundError(branch_id)

        next_name = current.name if name is None else name.strip()
        if not next_name:
            raise ValueError("Branch name cannot be blank.")
        next_address = current.address_text
        if update_address:
            normalized = address_text.strip() if address_text else None
            next_address = normalized or None

        updated = replace(
            current,
            name=next_name,
            address_text=next_address,
            updated_at=datetime.now(UTC),
        )
        return await _persist_branch_change(
            repository=self._repository,
            audit_writer=self._audit_writer,
            current=current,
            updated=updated,
            actor_user_id=actor_user_id,
            request_id=request_id,
            action="BRANCH_UPDATED",
        )


class ChangeBranchStatus:
    """Apply the explicit ACTIVE/INACTIVE Branch lifecycle transition."""

    def __init__(self, repository: BranchRepository, audit_writer: AuditWriter) -> None:
        self._repository = repository
        self._audit_writer = audit_writer

    async def execute(
        self,
        *,
        business_id: UUID,
        branch_id: UUID,
        actor_user_id: UUID,
        request_id: str,
        target_status: BranchStatus,
    ) -> Branch:
        current = await self._repository.get_for_update(business_id, branch_id)
        if current is None:
            raise BranchNotFoundError(branch_id)
        if current.status == target_status:
            return current
        if target_status == BranchStatus.INACTIVE and await self._repository.has_active_registers(
            business_id, branch_id
        ):
            raise BranchHasActiveRegistersError(branch_id)

        updated = replace(current, status=target_status, updated_at=datetime.now(UTC))
        action = (
            "BRANCH_ACTIVATED" if target_status == BranchStatus.ACTIVE else "BRANCH_DEACTIVATED"
        )
        return await _persist_branch_change(
            repository=self._repository,
            audit_writer=self._audit_writer,
            current=current,
            updated=updated,
            actor_user_id=actor_user_id,
            request_id=request_id,
            action=action,
        )


async def _persist_branch_change(
    *,
    repository: BranchRepository,
    audit_writer: AuditWriter,
    current: Branch,
    updated: Branch,
    actor_user_id: UUID,
    request_id: str,
    action: str,
) -> Branch:
    if updated == current:
        return current
    persisted = await repository.update(updated)
    await audit_writer.append(
        AuditEvent(
            business_id=current.business_id,
            actor_user_id=actor_user_id,
            entity_type="Branch",
            entity_id=current.id,
            action=action,
            occurred_at=persisted.updated_at,
            request_id=request_id,
            before=branch_audit_snapshot(current),
            after=branch_audit_snapshot(persisted),
        )
    )
    return persisted
