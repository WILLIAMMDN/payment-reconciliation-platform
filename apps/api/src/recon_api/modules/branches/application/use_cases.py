"""Branch application use cases."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

from recon_api.modules.branches.application.ports import BranchRepository
from recon_api.modules.branches.domain.entities import Branch
from recon_api.modules.branches.domain.enums import BranchStatus
from recon_api.modules.branches.domain.errors import BranchNotFoundError


class CreateBranch:
    """Create a new operational branch for the active business."""

    def __init__(self, repository: BranchRepository) -> None:
        self._repository = repository

    async def execute(
        self,
        *,
        business_id: UUID,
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
        return await self._repository.create(branch)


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
