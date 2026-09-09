"""Shift application use cases."""

from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

from recon_api.modules.shifts.application.ports import ShiftRepository
from recon_api.modules.shifts.domain.entities import Shift
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import (
    ActiveShiftAlreadyExistsError,
    InvalidOpeningCashError,
    RegisterNotFoundInBusinessError,
    ShiftNotFoundError,
)


class OpenShift:
    """Open a new operational cash register shift."""

    def __init__(self, repository: ShiftRepository) -> None:
        self._repository = repository

    async def execute(
        self,
        *,
        business_id: UUID,
        register_id: UUID,
        opened_by_user_id: UUID,
        opening_cash: Decimal,
        currency: str,
    ) -> Shift:
        if opening_cash < Decimal("0.00"):
            raise InvalidOpeningCashError("Opening cash cannot be negative.")

        # Invariant: Register must exist and belong to the active business
        register_exists = await self._repository.register_exists_in_business(
            business_id=business_id,
            register_id=register_id,
        )
        if not register_exists:
            raise RegisterNotFoundInBusinessError(register_id)

        # Invariant: Only one active shift per register at a time
        active_shift = await self._repository.get_active_by_register_id(
            business_id=business_id,
            register_id=register_id,
        )
        if active_shift is not None:
            raise ActiveShiftAlreadyExistsError(register_id)

        now = datetime.now(UTC)
        shift = Shift(
            id=uuid4(),
            business_id=business_id,
            register_id=register_id,
            opened_by_user_id=opened_by_user_id,
            closed_by_user_id=None,
            opened_at=now,
            closed_at=None,
            opening_cash=opening_cash,
            currency=currency,
            status=ShiftStatus.OPEN,
            created_at=now,
            updated_at=now,
        )
        return await self._repository.create(shift)


class GetCurrentShift:
    """Retrieve the currently open shift for a given register."""

    def __init__(self, repository: ShiftRepository) -> None:
        self._repository = repository

    async def execute(
        self,
        *,
        business_id: UUID,
        register_id: UUID,
    ) -> Shift | None:
        register_exists = await self._repository.register_exists_in_business(
            business_id=business_id,
            register_id=register_id,
        )
        if not register_exists:
            raise RegisterNotFoundInBusinessError(register_id)

        return await self._repository.get_active_by_register_id(
            business_id=business_id,
            register_id=register_id,
        )


class GetShift:
    """Retrieve a shift by ID within the active business context."""

    def __init__(self, repository: ShiftRepository) -> None:
        self._repository = repository

    async def execute(self, *, business_id: UUID, shift_id: UUID) -> Shift:
        shift = await self._repository.get_by_id(business_id=business_id, shift_id=shift_id)
        if shift is None:
            raise ShiftNotFoundError(shift_id)
        return shift
