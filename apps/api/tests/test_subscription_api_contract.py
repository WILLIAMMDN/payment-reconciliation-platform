"""OpenAPI boundary tests for the read-only subscription module."""

from fastapi import FastAPI


def test_subscription_api_exposes_only_read_operations(app: FastAPI) -> None:
    paths = app.openapi()["paths"]

    assert set(paths["/api/v1/subscription/current"]) == {"get"}
    assert set(paths["/api/v1/subscription/plans"]) == {"get"}


def test_subscription_contract_has_no_price_or_billing_cycle_fields(app: FastAPI) -> None:
    schemas = app.openapi()["components"]["schemas"]
    subscription_schema_names = {
        "BusinessSubscriptionRead",
        "CapabilityRead",
        "CurrentSubscriptionRead",
        "PlanEntitlementRead",
        "PlanRead",
    }
    serialized = str(
        {name: schema for name, schema in schemas.items() if name in subscription_schema_names}
    ).lower()

    assert "price" not in serialized
    assert "renewal" not in serialized
    assert "billing_cycle" not in serialized
