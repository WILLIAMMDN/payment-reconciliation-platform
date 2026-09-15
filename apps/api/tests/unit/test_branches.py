"""Unit tests for branch domain and application layer."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.branches.application.ports import BranchRepository
from recon_api.modules.branches.application.use_cases import (
    ChangeBranchStatus,
    CreateBranch,
    GetBranch,
    ListBranches,
    UpdateBranch,
)
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus
from recon_api.modules.branches.domain.errors import (
    BranchHasActiveRegistersError,
    BranchNotFoundError,
)


class InMemoryAuditWriter(AuditWriter):
    """In-memory audit writer for verifying append-only audit trail."""

    def __init__(self) -> None:
        self.events: list[AuditEvent] = []

    async def append(self, event: AuditEvent) -> None:
        self.events.append(event)


class InMemoryBranchRepository(BranchRepository):
    """In-memory branch repository for unit testing."""

    def __init__(self, active_registers: set[tuple[UUID, UUID]] | None = None) -> None:
        self.branches: dict[UUID, Branch] = {}
        self.active_registers: set[tuple[UUID, UUID]] = active_registers or set()

    async def create(self, branch: Branch) -> Branch:
        self.branches[branch.id] = branch
        return branch

    async def get_by_id(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        branch = self.branches.get(branch_id)
        if branch and branch.business_id == business_id:
            return branch
        return None

    async def get_for_update(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        return await self.get_by_id(business_id, branch_id)

    async def list_by_business_id(self, business_id: UUID) -> Sequence[Branch]:
        return [b for b in self.branches.values() if b.business_id == business_id]

    async def update(self, branch: Branch) -> Branch:
        self.branches[branch.id] = branch
        return branch

    async def has_active_registers(self, business_id: UUID, branch_id: UUID) -> bool:
        return (business_id, branch_id) in self.active_registers


@pytest.mark.anyio
async def test_create_branch_success() -> None:
    repo = InMemoryBranchRepository()
    audit = InMemoryAuditWriter()
    use_case = CreateBranch(repo, audit)
    biz_id = uuid4()
    actor_id = uuid4()

    branch = await use_case.execute(
        business_id=biz_id,
        actor_user_id=actor_id,
        request_id="req-123",
        name="  Sucursal Miraflores  ",
        address_text="  Av. Larco 456  ",
    )

    assert branch.id is not None
    assert branch.business_id == biz_id
    assert branch.name == "Sucursal Miraflores"
    assert branch.address_text == "Av. Larco 456"
    assert branch.status == BranchStatus.ACTIVE

    assert len(audit.events) == 1
    event = audit.events[0]
    assert event.action == "BRANCH_CREATED"
    assert event.entity_type == "Branch"
    assert event.entity_id == branch.id
    assert event.actor_user_id == actor_id
    assert event.before is None
    assert event.after["name"] == "Sucursal Miraflores"


@pytest.mark.anyio
async def test_create_branch_rejects_blank_name() -> None:
    repo = InMemoryBranchRepository()
    audit = InMemoryAuditWriter()
    use_case = CreateBranch(repo, audit)
    biz_id = uuid4()

    with pytest.raises(ValueError, match="Branch name cannot be blank"):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-123",
            name="   ",
        )


@pytest.mark.anyio
async def test_list_branches_isolated_by_business() -> None:
    repo = InMemoryBranchRepository()
    biz1 = uuid4()
    biz2 = uuid4()
    now = datetime.now(UTC)

    b1 = Branch(uuid4(), biz1, "Branch 1", None, BranchStatus.ACTIVE, now, now)
    b2 = Branch(uuid4(), biz2, "Branch 2", None, BranchStatus.ACTIVE, now, now)
    await repo.create(b1)
    await repo.create(b2)

    list_uc = ListBranches(repo)
    biz1_branches = await list_uc.execute(business_id=biz1)
    assert len(biz1_branches) == 1
    assert biz1_branches[0].id == b1.id


@pytest.mark.anyio
async def test_get_branch_by_id() -> None:
    repo = InMemoryBranchRepository()
    biz_id = uuid4()
    now = datetime.now(UTC)
    branch = Branch(uuid4(), biz_id, "Main", None, BranchStatus.ACTIVE, now, now)
    await repo.create(branch)

    get_uc = GetBranch(repo)
    found = await get_uc.execute(business_id=biz_id, branch_id=branch.id)
    assert found.id == branch.id

    with pytest.raises(BranchNotFoundError):
        await get_uc.execute(business_id=biz_id, branch_id=uuid4())

    other_biz = uuid4()
    with pytest.raises(BranchNotFoundError):
        await get_uc.execute(business_id=other_biz, branch_id=branch.id)


@pytest.mark.anyio
async def test_update_branch() -> None:
    repo = InMemoryBranchRepository()
    audit = InMemoryAuditWriter()
    biz_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)

    branch = Branch(uuid4(), biz_id, "Old Name", "Old Address", BranchStatus.ACTIVE, now, now)
    await repo.create(branch)

    use_case = UpdateBranch(repo, audit)
    updated = await use_case.execute(
        business_id=biz_id,
        branch_id=branch.id,
        actor_user_id=actor_id,
        request_id="req-update-1",
        name="  New Name  ",
        address_text="  New Address  ",
        update_address=True,
    )

    assert updated.name == "New Name"
    assert updated.address_text == "New Address"

    assert len(audit.events) == 1
    assert audit.events[0].action == "BRANCH_UPDATED"
    assert audit.events[0].before is not None and audit.events[0].after is not None
    assert audit.events[0].before["name"] == "Old Name"
    assert audit.events[0].after["name"] == "New Name"


@pytest.mark.anyio
async def test_change_branch_status_activate_and_deactivate() -> None:
    biz_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)

    # 1. Deactivate without active registers: succeeds
    repo = InMemoryBranchRepository(active_registers=set())
    audit = InMemoryAuditWriter()
    branch = Branch(uuid4(), biz_id, "Main Branch", None, BranchStatus.ACTIVE, now, now)
    await repo.create(branch)

    change_status = ChangeBranchStatus(repo, audit)
    deactivated = await change_status.execute(
        business_id=biz_id,
        branch_id=branch.id,
        actor_user_id=actor_id,
        request_id="req-deact",
        target_status=BranchStatus.INACTIVE,
    )
    assert deactivated.status == BranchStatus.INACTIVE
    assert len(audit.events) == 1
    assert audit.events[0].action == "BRANCH_DEACTIVATED"

    # 2. Activate: succeeds
    activated = await change_status.execute(
        business_id=biz_id,
        branch_id=branch.id,
        actor_user_id=actor_id,
        request_id="req-act",
        target_status=BranchStatus.ACTIVE,
    )
    assert activated.status == BranchStatus.ACTIVE
    assert len(audit.events) == 2
    assert audit.events[1].action == "BRANCH_ACTIVATED"


@pytest.mark.anyio
async def test_deactivate_branch_blocked_if_active_registers_exist() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)

    repo = InMemoryBranchRepository(active_registers={(biz_id, branch_id)})
    audit = InMemoryAuditWriter()
    branch = Branch(branch_id, biz_id, "Main Branch", None, BranchStatus.ACTIVE, now, now)
    await repo.create(branch)

    change_status = ChangeBranchStatus(repo, audit)
    with pytest.raises(BranchHasActiveRegistersError):
        await change_status.execute(
            business_id=biz_id,
            branch_id=branch_id,
            actor_user_id=actor_id,
            request_id="req-blocked",
            target_status=BranchStatus.INACTIVE,
        )

    # Verify no audit event written on rejected action
    assert len(audit.events) == 0
