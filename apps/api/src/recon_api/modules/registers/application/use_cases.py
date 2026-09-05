"""Register application use cases."""

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID, uuid4

from recon_api.modules.registers.application.ports import RegisterRepository
from recon_api.modules.registers.domain.entities import Register
from recon_api.modules.registers.domain.enums import RegisterStatus
from recon_api.modules.registers.domain.errors import (
    BranchNotFoundInBusinessError,
    RegisterCodeAlreadyExistsError,
    RegisterNotFoundError,
)


class CreateRegister:
    """Create a new cash register within a validated branch and business."""

    def __init__(self, repository: RegisterRepository) -> None:
        self._repository = repository

    async def execute(
        self,
        *,
        business_id: UUID,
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
        return await self._repository.create(register)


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
