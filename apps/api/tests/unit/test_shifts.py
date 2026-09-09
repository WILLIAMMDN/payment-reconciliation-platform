"""Unit tests for shift domain and application layer."""

from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from recon_api.modules.shifts.application.ports import ShiftRepository
from recon_api.modules.shifts.application.use_cases import (
    GetCurrentShift,
    GetShift,
    OpenShift,
)
from recon_api.modules.shifts.domain.entities import Shift
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.domain.errors import (
    ActiveShiftAlreadyExistsError,
    InvalidOpeningCashError,
    RegisterNotFoundInBusinessError,
    ShiftNotFoundError,
)


class InMemoryShiftRepository(ShiftRepository):
    """In-memory shift repository for unit testing."""

    def __init__(self, valid_registers: set[tuple[UUID, UUID]] | None = None) -> None:
        self.shifts: dict[UUID, Shift] = {}
        self.valid_registers: set[tuple[UUID, UUID]] = valid_registers or set()

    async def create(self, shift: Shift) -> Shift:
        # Check active shift simulation
        for existing in self.shifts.values():
            if existing.register_id == shift.register_id and existing.status == ShiftStatus.OPEN:
                raise ActiveShiftAlreadyExistsError(shift.register_id)
        self.shifts[shift.id] = shift
        return shift

    async def get_by_id(self, business_id: UUID, shift_id: UUID) -> Shift | None:
        shift = self.shifts.get(shift_id)
        if shift and shift.business_id == business_id:
            return shift
        return None

    async def get_active_by_register_id(
        self,
        business_id: UUID,
        register_id: UUID,
    ) -> Shift | None:
        for shift in self.shifts.values():
            if (
                shift.business_id == business_id
                and shift.register_id == register_id
                and shift.status == ShiftStatus.OPEN
            ):
                return shift
        return None

    async def register_exists_in_business(self, business_id: UUID, register_id: UUID) -> bool:
        return (business_id, register_id) in self.valid_registers


@pytest.mark.anyio
async def test_open_shift_success() -> None:
    biz_id = uuid4()
    reg_id = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers={(biz_id, reg_id)})
    use_case = OpenShift(repo)

    shift = await use_case.execute(
        business_id=biz_id,
        register_id=reg_id,
        opened_by_user_id=user_id,
        opening_cash=Decimal("150.50"),
        currency="PEN",
    )

    assert shift.id is not None
    assert shift.business_id == biz_id
    assert shift.register_id == reg_id
    assert shift.opened_by_user_id == user_id
    assert shift.closed_by_user_id is None
    assert shift.opening_cash == Decimal("150.50")
    assert shift.currency == "PEN"
    assert shift.status == ShiftStatus.OPEN
    assert shift.closed_at is None


@pytest.mark.anyio
async def test_open_shift_persists_business_currency_snapshot() -> None:
    biz_id = uuid4()
    reg_id_1 = uuid4()
    reg_id_2 = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers={(biz_id, reg_id_1), (biz_id, reg_id_2)})
    use_case = OpenShift(repo)

    shift_pen = await use_case.execute(
        business_id=biz_id,
        register_id=reg_id_1,
        opened_by_user_id=user_id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
    )
    assert shift_pen.currency == "PEN"

    shift_usd = await use_case.execute(
        business_id=biz_id,
        register_id=reg_id_2,
        opened_by_user_id=user_id,
        opening_cash=Decimal("100.00"),
        currency="USD",
    )
    assert shift_usd.currency == "USD"


@pytest.mark.anyio
async def test_open_shift_rejects_negative_cash() -> None:
    biz_id = uuid4()
    reg_id = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers={(biz_id, reg_id)})
    use_case = OpenShift(repo)

    with pytest.raises(InvalidOpeningCashError):
        await use_case.execute(
            business_id=biz_id,
            register_id=reg_id,
            opened_by_user_id=user_id,
            opening_cash=Decimal("-10.00"),
            currency="PEN",
        )


@pytest.mark.anyio
async def test_open_shift_rejects_foreign_register() -> None:
    biz_id = uuid4()
    foreign_reg_id = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers=set())
    use_case = OpenShift(repo)

    with pytest.raises(RegisterNotFoundInBusinessError):
        await use_case.execute(
            business_id=biz_id,
            register_id=foreign_reg_id,
            opened_by_user_id=user_id,
            opening_cash=Decimal("100.00"),
            currency="PEN",
        )


@pytest.mark.anyio
async def test_open_shift_rejects_concurrent_active_shift() -> None:
    biz_id = uuid4()
    reg_id = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers={(biz_id, reg_id)})
    use_case = OpenShift(repo)

    await use_case.execute(
        business_id=biz_id,
        register_id=reg_id,
        opened_by_user_id=user_id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
    )

    with pytest.raises(ActiveShiftAlreadyExistsError):
        await use_case.execute(
            business_id=biz_id,
            register_id=reg_id,
            opened_by_user_id=user_id,
            opening_cash=Decimal("50.00"),
            currency="PEN",
        )


@pytest.mark.anyio
async def test_get_current_and_get_by_id_shift() -> None:
    biz_id = uuid4()
    reg_id = uuid4()
    user_id = uuid4()
    repo = InMemoryShiftRepository(valid_registers={(biz_id, reg_id)})
    open_uc = OpenShift(repo)
    shift = await open_uc.execute(
        business_id=biz_id,
        register_id=reg_id,
        opened_by_user_id=user_id,
        opening_cash=Decimal("75.00"),
        currency="PEN",
    )

    current_uc = GetCurrentShift(repo)
    current = await current_uc.execute(business_id=biz_id, register_id=reg_id)
    assert current is not None
    assert current.id == shift.id
    assert current.currency == "PEN"

    get_uc = GetShift(repo)
    found = await get_uc.execute(business_id=biz_id, shift_id=shift.id)
    assert found.id == shift.id
    assert found.currency == "PEN"

    with pytest.raises(ShiftNotFoundError):
        await get_uc.execute(business_id=biz_id, shift_id=uuid4())


def test_open_shift_request_money_boundary_valid() -> None:
    from recon_api.modules.shifts.presentation.schemas import OpenShiftRequest

    valid_amounts = ["0.00", "1.00", "100.00", "150.25"]
    reg_id = uuid4()

    for amount in valid_amounts:
        req = OpenShiftRequest.model_validate({"register_id": str(reg_id), "opening_cash": amount})
        assert req.opening_cash == Decimal(amount)


def test_open_shift_request_money_boundary_rejected() -> None:
    import json

    from pydantic import ValidationError

    from recon_api.modules.shifts.presentation.schemas import OpenShiftRequest

    reg_id = str(uuid4())
    rejected_values = [
        0,
        100,
        100.0,
        100.25,
        "1e2",
        "NaN",
        "Infinity",
        "-1.00",
        "100.001",
        "100",
        "100.0",
        True,
        False,
    ]

    for val in rejected_values:
        payload = json.dumps({"register_id": reg_id, "opening_cash": val})
        with pytest.raises(ValidationError):
            OpenShiftRequest.model_validate_json(payload)


def test_open_shift_request_forbids_client_currency() -> None:
    from pydantic import ValidationError

    from recon_api.modules.shifts.presentation.schemas import OpenShiftRequest

    with pytest.raises(ValidationError):
        OpenShiftRequest.model_validate(
            {
                "register_id": str(uuid4()),
                "opening_cash": "100.00",
                "currency": "PEN",
            }
        )


def test_shift_read_serialization() -> None:
    from datetime import UTC, datetime

    from recon_api.modules.shifts.presentation.schemas import ShiftRead

    now = datetime.now(UTC)
    shift = Shift(
        id=uuid4(),
        business_id=uuid4(),
        register_id=uuid4(),
        opened_by_user_id=uuid4(),
        closed_by_user_id=None,
        opened_at=now,
        closed_at=None,
        opening_cash=Decimal("100.00"),
        currency="PEN",
        status=ShiftStatus.OPEN,
        created_at=now,
        updated_at=now,
    )

    read = ShiftRead.from_domain(shift)
    data = read.model_dump(mode="json")
    assert data["opening_cash"] == "100.00"
    assert data["currency"] == "PEN"
