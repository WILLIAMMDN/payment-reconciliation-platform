"""Unit tests for register domain and application layer."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.registers.application.ports import RegisterRepository
from recon_api.modules.registers.application.use_cases import (
    CreateRegister,
    GetRegister,
    ListRegisters,
)
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.domain.errors import (
    BranchNotFoundInBusinessError,
    RegisterCodeAlreadyExistsError,
    RegisterNotFoundError,
)


class InMemoryRegisterRepository(RegisterRepository):
    """In-memory register repository for unit testing."""

    def __init__(self, valid_branches: set[tuple[UUID, UUID]] | None = None) -> None:
        self.registers: dict[UUID, Register] = {}
        self.valid_branches: set[tuple[UUID, UUID]] = valid_branches or set()

    async def create(self, register: Register) -> Register:
        self.registers[register.id] = register
        return register

    async def get_by_id(self, business_id: UUID, register_id: UUID) -> Register | None:
        reg = self.registers.get(register_id)
        if reg and reg.business_id == business_id:
            return reg
        return None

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

    async def branch_exists_in_business(self, business_id: UUID, branch_id: UUID) -> bool:
        return (business_id, branch_id) in self.valid_branches


@pytest.mark.anyio
async def test_create_register_success() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    use_case = CreateRegister(repo)

    register = await use_case.execute(
        business_id=biz_id,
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


@pytest.mark.anyio
async def test_create_register_rejects_foreign_branch() -> None:
    biz_id = uuid4()
    other_branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches=set())
    use_case = CreateRegister(repo)

    with pytest.raises(BranchNotFoundInBusinessError):
        await use_case.execute(
            business_id=biz_id,
            branch_id=other_branch_id,
            name="Caja 1",
            code="CAJA-01",
        )


@pytest.mark.anyio
async def test_create_register_rejects_duplicate_code() -> None:
    biz_id = uuid4()
    branch_id = uuid4()
    repo = InMemoryRegisterRepository(valid_branches={(biz_id, branch_id)})
    use_case = CreateRegister(repo)

    await use_case.execute(
        business_id=biz_id,
        branch_id=branch_id,
        name="Caja 1",
        code="CAJA-01",
    )

    with pytest.raises(RegisterCodeAlreadyExistsError):
        await use_case.execute(
            business_id=biz_id,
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
