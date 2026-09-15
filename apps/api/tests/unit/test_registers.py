"""Unit tests for register domain and application layer."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.registers.application.ports import RegisterRepository
from recon_api.modules.registers.application.use_cases import (
    ChangeRegisterStatus,
    CreateRegister,
    GetRegister,
    ListRegisters,
    UpdateRegister,
)
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.domain.errors import (
    BranchNotActiveError,
    BranchNotFoundInBusinessError,
    RegisterCodeAlreadyExistsError,
    RegisterHasOpenShiftError,
    RegisterNotFoundError,
)


class InMemoryAuditWriter(AuditWriter):
    """In-memory audit writer for verifying append-only audit trail."""

    def __init__(self) -> None:
        self.events: list[AuditEvent] = []

    async def append(self, event: AuditEvent) -> None:
        self.events.append(event)


class InMemoryRegisterRepository(RegisterRepository):
    """In-memory register repository for unit testing."""

    def __init__(
        self,
        valid_branches: set[tuple[UUID, UUID]] | None = None,
        active_branches: set[tuple[UUID, UUID]] | None = None,
        registers_with_open_shift: set[tuple[UUID, UUID]] | None = None,
    ) -> None:
        self.registers: dict[UUID, Register] = {}
        self.valid_branches: set[tuple[UUID, UUID]] = valid_branches or set()
        self.active_branches: set[tuple[UUID, UUID]] = (
            active_branches if active_branches is not None else self.valid_branches
        )
        self.registers_with_open_shift: set[tuple[UUID, UUID]] = (
            registers_with_open_shift or set()
        )

    async def create(self, register: Register) -> Register:
        self.registers[register.id] = register
        return register

    async def get_by_id(self, business_id: UUID, register_id: UUID) -> Register | None:
        reg = self.registers.get(register_id)
        if reg and reg.business_id == business_id:
            return reg
        return None

    async def get_for_update(self, business_id: UUID, register_id: UUID) -> Register | None:
        return await self.get_by_id(business_id, register_id)

    async def get_by_code(self, business_id: UUID, code: str) -> Register | None:
        for reg in self.registers.values():
            if reg.business_id == business_id and reg.code == code:
                return reg
        return None

    async def list_by_business_id(
        self,
        business_id: UUID,
        branch_id: UUID | None = None,
    ) -> Sequence[Register]:
        return [
            r
            for r in self.registers.values()
            if r.business_id == business_id and (branch_id is None or r.branch_id == branch_id)
        ]

    async def update(self, register: Register) -> Register:
        self.registers[register.id] = register
        return register

    async def branch_exists_in_business(self, business_id: UUID, branch_id: UUID) -> bool:
        return (business_id, branch_id) in self.valid_branches

    async def branch_is_active(self, business_id: UUID, branch_id: UUID) -> bool:
        return (business_id, branch_id) in self.active_branches

    async def has_open_shift(self, business_id: UUID, register_id: UUID) -> bool:
        return (business_id, register_id) in self.registers_with_open_shift


@pytest.mark.anyio
async def test_create_register_success() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    actor_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    audit = InMemoryAuditWriter()
    use_case = CreateRegister(repo, audit)

    register = await use_case.execute(
        business_id=biz_id,
        actor_user_id=actor_id,
        request_id="req-123",
        branch_id=branch_id,
        name="  Caja Mostrador  ",
        code="  caja-01  ",
    )

    assert register.id is not None
    assert register.business_id == biz_id
    assert register.branch_id == branch_id
    assert register.name == "Caja Mostrador"
    assert register.code == "CAJA-01"
    assert register.status == RegisterStatus.ACTIVE

    assert len(audit.events) == 1
    event = audit.events[0]
    assert event.action == "REGISTER_CREATED"
    assert event.entity_type == "Register"
    assert event.entity_id == register.id
    assert event.actor_user_id == actor_id
    assert event.before is None
    assert event.after["name"] == "Caja Mostrador"
    assert event.after["code"] == "CAJA-01"


@pytest.mark.anyio
async def test_create_register_rejects_foreign_branch() -> None:
    biz_id = uuid4()
    other_branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches=set())
    audit = InMemoryAuditWriter()
    use_case = CreateRegister(repo, audit)

    with pytest.raises(BranchNotFoundInBusinessError):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-123",
            branch_id=other_branch_id,
            name="Caja 1",
            code="CAJA-01",
        )


@pytest.mark.anyio
async def test_create_register_rejects_inactive_branch() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    repo = InMemoryRegisterRepository(
        valid_branches={(biz_id, branch_id)},
        active_branches=set(),
    )
    audit = InMemoryAuditWriter()
    use_case = CreateRegister(repo, audit)

    with pytest.raises(BranchNotActiveError):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-123",
            branch_id=branch_id,
            name="Caja 1",
            code="CAJA-01",
        )


@pytest.mark.anyio
async def test_create_register_rejects_duplicate_code() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    audit = InMemoryAuditWriter()
    use_case = CreateRegister(repo, audit)

    await use_case.execute(
        business_id=biz_id,
        actor_user_id=uuid4(),
        request_id="req-1",
        branch_id=branch_id,
        name="Caja 1",
        code="CAJA-01",
    )

    with pytest.raises(RegisterCodeAlreadyExistsError):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-2",
            branch_id=branch_id,
            name="Caja 2",
            code="caja-01",
        )


@pytest.mark.anyio
async def test_list_and_get_register() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    now = datetime.now(UTC)
    reg = Register(uuid4(), biz_id, branch_id, "Caja 1", "CAJA-01", RegisterStatus.ACTIVE, now, now)
    await repo.create(reg)

    list_uc = ListRegisters(repo)
    registers = await list_uc.execute(business_id=biz_id)
    assert len(registers) == 1
    assert registers[0].id == reg.id

    get_uc = GetRegister(repo)
    found = await get_uc.execute(business_id=biz_id, register_id=reg.id)
    assert found.id == reg.id

    with pytest.raises(RegisterNotFoundError):
        await get_uc.execute(business_id=biz_id, register_id=uuid4())


@pytest.mark.anyio
async def test_update_register() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    audit = InMemoryAuditWriter()
    reg = Register(
        uuid4(), biz_id, branch_id, "Old Name", "CAJA-01", RegisterStatus.ACTIVE, now, now
    )
    await repo.create(reg)

    use_case = UpdateRegister(repo, audit)
    updated = await use_case.execute(
        business_id=biz_id,
        register_id=reg.id,
        actor_user_id=actor_id,
        request_id="req-update",
        name="  Caja Actualizada  ",
        code="  caja-principal  ",
    )

    assert updated.name == "Caja Actualizada"
    assert updated.code == "CAJA-PRINCIPAL"

    assert len(audit.events) == 1
    assert audit.events[0].action == "REGISTER_UPDATED"
    assert audit.events[0].before is not None and audit.events[0].after is not None
    assert audit.events[0].before["name"] == "Old Name"
    assert audit.events[0].after["name"] == "Caja Actualizada"


@pytest.mark.anyio
async def test_change_register_status_and_open_shift_protection() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    register_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)

    # 1. Deactivation blocked if register has open shift
    repo = InMemoryRegisterRepository(
        valid_branches={(biz_id, branch_id)},
        registers_with_open_shift={(biz_id, register_id)},
    )
    audit = InMemoryAuditWriter()
    reg = Register(
        register_id, biz_id, branch_id, "Caja 1", "CAJA-01", RegisterStatus.ACTIVE, now, now
    )
    await repo.create(reg)

    change_status = ChangeRegisterStatus(repo, audit)
    with pytest.raises(RegisterHasOpenShiftError):
        await change_status.execute(
            business_id=biz_id,
            register_id=register_id,
            actor_user_id=actor_id,
            request_id="req-deact-fail",
            target_status=RegisterStatus.INACTIVE,
        )

    # 2. Deactivation succeeds when no open shift
    repo.registers_with_open_shift.clear()
    deactivated = await change_status.execute(
        business_id=biz_id,
        register_id=register_id,
        actor_user_id=actor_id,
        request_id="req-deact-ok",
        target_status=RegisterStatus.INACTIVE,
    )
    assert deactivated.status == RegisterStatus.INACTIVE
    assert len(audit.events) == 1
    assert audit.events[0].action == "REGISTER_DEACTIVATED"

    # 3. Activation succeeds if branch is active
    activated = await change_status.execute(
        business_id=biz_id,
        register_id=register_id,
        actor_user_id=actor_id,
        request_id="req-act-ok",
        target_status=RegisterStatus.ACTIVE,
    )
    assert activated.status == RegisterStatus.ACTIVE
    assert len(audit.events) == 2
    assert audit.events[1].action == "REGISTER_ACTIVATED"
