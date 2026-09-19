"""Focused unit coverage for the external POS integration slice."""

from collections.abc import Iterable, Iterator
from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, cast
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.external_sales.application import use_cases as external_use_cases
from recon_api.modules.external_sales.application.use_cases import (
    ExternalPosService,
    _items_fingerprint,
)
from recon_api.modules.external_sales.infrastructure.models import (
    ExternalLocationMappingRecord,
    ExternalSaleItemRecord,
    ExternalSaleRecord,
    ExternalSystemRecord,
)
from recon_api.modules.external_sales.presentation.schemas import ExternalSaleImport
from recon_api.modules.payments.domain.enums import PaymentMethod, PaymentSource


class _ScalarResult:
    def __init__(self, values: Iterable[Any]) -> None:
        self._values = list(values)

    def __iter__(self) -> Iterator[Any]:
        return iter(self._values)


class FakeAsyncSession:
    """Minimal caller-owned async session used to exercise the orchestration logic."""

    def __init__(self, scalar_results: list[Any]) -> None:
        self.scalar_results = list(scalar_results)
        self.added: list[Any] = []
        self.executed: list[Any] = []

    async def scalar(self, _statement: Any) -> Any:
        if not self.scalar_results:
            raise AssertionError("Unexpected scalar() call")
        return self.scalar_results.pop(0)

    async def scalars(self, _statement: Any) -> _ScalarResult:
        return _ScalarResult([])

    async def execute(self, statement: Any, _params: Any = None) -> Any:
        self.executed.append(statement)
        return SimpleNamespace()

    def add(self, value: Any) -> None:
        self.added.append(value)

    async def flush(self) -> None:
        return None


def _patch_financial_commands(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_replay(*_args: Any, **_kwargs: Any) -> None:
        return None

    async def claim(*_args: Any, **_kwargs: Any) -> Any:
        return SimpleNamespace(is_replay=False, record_id=uuid4())

    async def noop(*_args: Any, **_kwargs: Any) -> None:
        return None

    monkeypatch.setattr(external_use_cases, "find_completed_command", no_replay)
    monkeypatch.setattr(external_use_cases, "claim_command", claim)
    monkeypatch.setattr(external_use_cases, "complete_command", noop)
    monkeypatch.setattr(external_use_cases, "record_financial_event", noop)


def test_item_fingerprint_detects_product_detail_changes() -> None:
    original = [
        {
            "line_number": 1,
            "external_product_id": "P-100",
            "sku": "COCA-500",
            "description": "Coca Cola 500 ml",
            "quantity": "2",
            "unit_price": Decimal("5.00"),
            "subtotal": Decimal("10.00"),
        }
    ]
    changed = [{**original[0], "quantity": "3", "subtotal": Decimal("15.00")}]

    assert _items_fingerprint(original) != _items_fingerprint(changed)


def test_external_sale_schema_rejects_json_number_money() -> None:
    with pytest.raises(ValidationError):
        ExternalSaleImport.model_validate(
            {
                "external_sale_id": "A-100",
                "external_branch_ref": "URIPA",
                "external_register_ref": "CAJA-01",
                "total_amount": 27.50,
                "currency": "PEN",
                "occurred_at": "2026-09-18T18:42:00-05:00",
                "items": [],
            }
        )


@pytest.mark.anyio
async def test_import_external_sale_preserves_pos_items_and_location_mapping(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _patch_financial_commands(monkeypatch)
    business_id = uuid4()
    user_id = uuid4()
    system_id = uuid4()
    branch_id = uuid4()
    register_id = uuid4()
    now = datetime.now(UTC)

    system = ExternalSystemRecord(
        id=system_id,
        business_id=business_id,
        created_by_user_id=user_id,
        name="PLAZITA POS",
        system_type="GENERIC_POS",
        status="ACTIVE",
        created_at=now,
        updated_at=now,
    )
    mapping = ExternalLocationMappingRecord(
        id=uuid4(),
        business_id=business_id,
        external_system_id=system_id,
        external_branch_ref="URIPA",
        external_register_ref="CAJA-01",
        branch_id=branch_id,
        register_id=register_id,
        created_at=now,
    )
    session = FakeAsyncSession([system, None, mapping])

    result = await ExternalPosService(cast(AsyncSession, session)).import_sale(
        business_id=business_id,
        business_currency="PEN",
        actor_user_id=user_id,
        external_system_id=system_id,
        external_sale_id="A-004381",
        sale_number="B001-004381",
        external_branch_ref="URIPA",
        external_register_ref="CAJA-01",
        total_amount=Decimal("27.50"),
        currency="PEN",
        occurred_at=datetime(2026, 9, 18, 23, 42, tzinfo=UTC),
        items=[
            {
                "line_number": 1,
                "external_product_id": "P-100",
                "sku": "COCA-500",
                "description": "Coca Cola 500 ml",
                "quantity": "2",
                "unit_price": Decimal("5.00"),
                "subtotal": Decimal("10.00"),
            },
            {
                "line_number": 2,
                "external_product_id": "P-200",
                "sku": "DET-01",
                "description": "Detergente",
                "quantity": "1",
                "unit_price": Decimal("12.50"),
                "subtotal": Decimal("12.50"),
            },
        ],
        raw_payload={"source": "plazita"},
        idempotency_key="import-A-004381",
        request_id="test-request",
    )

    assert result["external_sale_id"] == "A-004381"
    assert result["branch_id"] == str(branch_id)
    assert result["register_id"] == str(register_id)
    assert result["total_amount"] == "27.50"
    assert [item["description"] for item in result["items"]] == [
        "Coca Cola 500 ml",
        "Detergente",
    ]
    assert any(isinstance(value, ExternalSaleRecord) for value in session.added)
    assert sum(isinstance(value, ExternalSaleItemRecord) for value in session.added) == 2


@pytest.mark.anyio
async def test_external_sale_payment_uses_external_system_origin(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _patch_financial_commands(monkeypatch)
    business_id = uuid4()
    user_id = uuid4()
    sale_id = uuid4()
    client_capture_id = uuid4()
    now = datetime.now(UTC)
    sale = ExternalSaleRecord(
        id=sale_id,
        business_id=business_id,
        external_system_id=uuid4(),
        branch_id=uuid4(),
        register_id=uuid4(),
        imported_by_user_id=user_id,
        external_sale_id="A-004381",
        sale_number="B001-004381",
        external_branch_ref="URIPA",
        external_register_ref="CAJA-01",
        total_amount=Decimal("27.50"),
        currency="PEN",
        occurred_at=now,
        imported_at=now,
        raw_payload={},
    )
    session = FakeAsyncSession([sale, None])

    result = await ExternalPosService(cast(AsyncSession, session)).record_external_payment(
        business_id=business_id,
        business_currency="PEN",
        actor_user_id=user_id,
        sale_id=sale_id,
        client_capture_id=client_capture_id,
        method=PaymentMethod.YAPE,
        amount=Decimal("27.50"),
        currency="PEN",
        occurred_at=now,
        idempotency_key="pay-A-004381",
        request_id="test-request",
    )

    assert result["source"] == PaymentSource.EXTERNAL_SYSTEM.value
    assert result["external_sale_id"] == str(sale_id)
    assert result["amount"] == "27.50"
    assert result["method"] == PaymentMethod.YAPE.value
