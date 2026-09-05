"""Unit tests for branch domain and application layer."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.branches.application.ports import BranchRepository
from recon_api.modules.branches.application.use_cases import CreateBranch, GetBranch, ListBranches
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus
from recon_api.modules.branches.domain.errors import BranchNotFoundError


class InMemoryBranchRepository(BranchRepository):
    """In-memory branch repository for unit testing."""

    def __init__(self) -> None:
        self.branches: dict[UUID, Branch] = {}

    async def create(self, branch: Branch) -> Branch:
        self.branches[branch.id] = branch
        return branch

    async def get_by_id(self, business_id: UUID, branch_id: UUID) -> Branch | None:
        branch = self.branches.get(branch_id)
        if branch and branch.business_id == business_id:
            return branch
        return None

    async def list_by_business_id(self, business_id: UUID) -> Sequence[Branch]:
        return [b for b in self.branches.values() if b.business_id == business_id]


@pytest.mark.anyio
async def test_create_branch_success() -> None:
    repo = InMemoryBranchRepository()
    use_case = CreateBranch(repo)
    biz_id = uuid4()

    branch = await use_case.execute(
        business_id=biz_id,
        name="  Sucursal Miraflores  ",
        address_text="  Av. Larco 456  ",
    )

    assert branch.id is not None
    assert branch.business_id == biz_id
    assert branch.name == "Sucursal Miraflores"
    assert branch.address_text == "Av. Larco 456"
    assert branch.status == BranchStatus.ACTIVE


@pytest.mark.anyio
async def test_create_branch_rejects_blank_name() -> None:
    repo = InMemoryBranchRepository()
    use_case = CreateBranch(repo)
    biz_id = uuid4()

    with pytest.raises(ValueError, match="Branch name cannot be blank"):
        await use_case.execute(business_id=biz_id, name="   ")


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
