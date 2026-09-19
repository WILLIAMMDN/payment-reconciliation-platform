"""Unit tests for external POS identity and authorization rules."""

from datetime import UTC, datetime
from decimal import Decimal

from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.domain.permissions import Permission, has_permission
from recon_api.modules.pos_integrations.application.use_cases import external_sale_payload_hash


def _items() -> list[dict[str, object]]:
    return [
        {
            "line_number": 2,
            "external_product_id": "P-2",
            "sku": "SKU-2",
            "description": "Detergente",
            "quantity": Decimal("1.000"),
            "unit_price": Decimal("12.50"),
            "line_total": Decimal("12.50"),
        },
        {
            "line_number": 1,
            "external_product_id": "P-1",
            "sku": "SKU-1",
            "description": "Gaseosa",
            "quantity": Decimal("2.000"),
            "unit_price": Decimal("5.00"),
            "line_total": Decimal("10.00"),
        },
    ]


def _hash(items: list[dict[str, object]]) -> str:
    return external_sale_payload_hash(
        external_sale_id="SALE-4381",
        receipt_number="B001-4381",
        external_branch_key="URIPA",
        external_register_key="CAJA-02",
        total_amount=Decimal("22.50"),
        currency="PEN",
        occurred_at=datetime(2026, 9, 18, 18, 42, tzinfo=UTC),
        items=items,
    )


def test_external_sale_hash_is_stable_when_items_arrive_out_of_order() -> None:
    items = _items()
    assert _hash(items) == _hash(list(reversed(items)))


def test_external_sale_hash_changes_when_financial_content_changes() -> None:
    items = _items()
    changed = [dict(item) for item in items]
    changed[0]["line_total"] = Decimal("13.00")
    assert _hash(items) != _hash(changed)


def test_worker_can_view_and_match_but_cannot_manage_or_import() -> None:
    assert has_permission(
        BusinessRole.WORKER,
        Permission.VIEW_EXTERNAL_SALE,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert has_permission(
        BusinessRole.WORKER,
        Permission.MATCH_EXTERNAL_PAYMENT,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert not has_permission(
        BusinessRole.WORKER,
        Permission.MANAGE_POS_INTEGRATION,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert not has_permission(
        BusinessRole.WORKER,
        Permission.IMPORT_EXTERNAL_SALE,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )


def test_owner_can_manage_companion_mode_in_digital_only_workflow() -> None:
    assert has_permission(
        BusinessRole.OWNER,
        Permission.MANAGE_POS_INTEGRATION,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert has_permission(
        BusinessRole.OWNER,
        Permission.IMPORT_EXTERNAL_SALE,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
