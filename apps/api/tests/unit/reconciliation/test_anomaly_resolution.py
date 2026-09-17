"""Unit tests for reconciliation anomaly resolution domain, schemas, and policy."""

from datetime import UTC, datetime
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from pydantic import ValidationError

from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.domain.permissions import (
    AuthorizationPolicy,
    Permission,
    has_permission,
)
from recon_api.modules.reconciliation.application.use_cases import (
    ResolveReconciliationAnomaly,
    reconciliation_summary,
)
from recon_api.modules.reconciliation.domain.entities import (
    ReconciliationAnomaly,
    ReconciliationAnomalyResolution,
)
from recon_api.modules.reconciliation.domain.enums import (
    ReconciliationAnomalyStatus,
    ReconciliationAnomalyType,
)
from recon_api.modules.reconciliation.domain.errors import (
    AnomalyAlreadyResolvedError,
    InvalidResolutionReasonError,
    ReconciliationAnomalyNotFoundError,
)
from recon_api.modules.reconciliation.infrastructure.models import (
    ReconciliationAnomalyRecord,
    ReconciliationAnomalyResolutionRecord,
)
from recon_api.modules.reconciliation.presentation.schemas import (
    AnomalyResolutionCreate,
    AnomalyResolutionRead,
    ReconciliationAnomalyRead,
)


def _sample_anomaly(
    *,
    status: ReconciliationAnomalyStatus = ReconciliationAnomalyStatus.OPEN,
    resolution: ReconciliationAnomalyResolution | None = None,
) -> ReconciliationAnomaly:
    return ReconciliationAnomaly(
        id=uuid4(),
        business_id=uuid4(),
        reconciliation_run_id=uuid4(),
        shift_id=uuid4(),
        type=ReconciliationAnomalyType.PAYMENT_AMOUNT_MISMATCH,
        status=status,
        sale_id=None,
        payment_id=uuid4(),
        related_payment_id=None,
        expected_amount=Decimal("50.0000"),
        observed_amount=Decimal("40.0000"),
        currency="PEN",
        details={"reason_code": "AMOUNT_DIFF"},
        created_at=datetime.now(UTC),
        resolution=resolution,
    )


def test_permission_policy_for_resolve_anomaly() -> None:
    """Verify OWNER and ADMIN hold the capability in FULL mode; others denied."""
    # FULL mode
    assert has_permission(
        BusinessRole.OWNER,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.FULL,
    )
    assert has_permission(
        BusinessRole.ADMIN,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.FULL,
    )
    assert not has_permission(
        BusinessRole.WORKER,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.FULL,
    )

    # DIGITAL_ONLY mode excludes physical shift capabilities
    assert not has_permission(
        BusinessRole.OWNER,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert not has_permission(
        BusinessRole.ADMIN,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )
    assert not has_permission(
        BusinessRole.WORKER,
        Permission.RESOLVE_RECONCILIATION_ANOMALY,
        BusinessWorkflowMode.DIGITAL_ONLY,
    )


def test_permissions_for_enumeration_includes_resolution() -> None:
    owner_perms = AuthorizationPolicy.permissions_for(BusinessRole.OWNER, BusinessWorkflowMode.FULL)
    admin_perms = AuthorizationPolicy.permissions_for(BusinessRole.ADMIN, BusinessWorkflowMode.FULL)
    worker_perms = AuthorizationPolicy.permissions_for(
        BusinessRole.WORKER, BusinessWorkflowMode.FULL
    )

    assert Permission.RESOLVE_RECONCILIATION_ANOMALY in owner_perms
    assert Permission.RESOLVE_RECONCILIATION_ANOMALY in admin_perms
    assert Permission.RESOLVE_RECONCILIATION_ANOMALY not in worker_perms


def test_schema_reason_validation() -> None:
    """Reason must trim whitespace, enforce bounds 3-500, and reject empty/whitespace."""
    # Valid
    payload = AnomalyResolutionCreate(reason="  Checked invoice #1234  ")
    assert payload.reason == "Checked invoice #1234"

    # Too short (< 3 chars after trim)
    with pytest.raises(ValidationError):
        AnomalyResolutionCreate(reason="   ab   ")

    # Blank / whitespace only
    with pytest.raises(ValidationError):
        AnomalyResolutionCreate(reason="      ")

    # Empty
    with pytest.raises(ValidationError):
        AnomalyResolutionCreate(reason="")

    # Too long (> 500 chars)
    with pytest.raises(ValidationError):
        AnomalyResolutionCreate(reason="x" * 501)


def test_reconciliation_summary_excludes_resolved_anomalies() -> None:
    """total_open_anomalies and counts_by_type only reflect OPEN anomalies."""
    now = datetime.now(UTC)
    res = ReconciliationAnomalyResolution(
        id=uuid4(),
        business_id=uuid4(),
        shift_id=uuid4(),
        reconciliation_run_id=uuid4(),
        anomaly_id=uuid4(),
        resolved_by_user_id=uuid4(),
        reason="Verified bank voucher manually.",
        resolved_at=now,
        created_at=now,
    )

    anomaly1 = _sample_anomaly(status=ReconciliationAnomalyStatus.OPEN)
    anomaly2 = _sample_anomaly(status=ReconciliationAnomalyStatus.RESOLVED, resolution=res)
    anomaly3 = ReconciliationAnomaly(
        id=uuid4(),
        business_id=uuid4(),
        reconciliation_run_id=uuid4(),
        shift_id=uuid4(),
        type=ReconciliationAnomalyType.SALE_WITHOUT_PAYMENT,
        status=ReconciliationAnomalyStatus.OPEN,
        sale_id=uuid4(),
        payment_id=None,
        related_payment_id=None,
        expected_amount=Decimal("100.0000"),
        observed_amount=Decimal("0.0000"),
        currency="PEN",
        details={"reason_code": "UNPAID"},
        created_at=now,
    )

    summary = reconciliation_summary(
        (anomaly1, anomaly2, anomaly3),
        cash_close_difference=Decimal("0.0000"),
    )

    # Only anomaly1 and anomaly3 are OPEN
    assert summary["total_open_anomalies"] == 2
    assert summary["counts_by_type"][ReconciliationAnomalyType.PAYMENT_AMOUNT_MISMATCH.value] == 1
    assert summary["counts_by_type"][ReconciliationAnomalyType.SALE_WITHOUT_PAYMENT.value] == 1
    assert sum(summary["counts_by_type"].values()) == 2
    assert summary["cash_close_difference"] == "0.0000"


def test_reconciliation_anomaly_read_schema_serialization() -> None:
    now = datetime.now(UTC)
    resolution = ReconciliationAnomalyResolution(
        id=uuid4(),
        business_id=uuid4(),
        shift_id=uuid4(),
        reconciliation_run_id=uuid4(),
        anomaly_id=uuid4(),
        resolved_by_user_id=uuid4(),
        reason="Documented after audit call.",
        resolved_at=now,
        created_at=now,
    )
    anomaly = _sample_anomaly(
        status=ReconciliationAnomalyStatus.RESOLVED,
        resolution=resolution,
    )

    schema = ReconciliationAnomalyRead(
        id=anomaly.id,
        type=anomaly.type,
        status=anomaly.status,
        sale_id=anomaly.sale_id,
        payment_id=anomaly.payment_id,
        related_payment_id=anomaly.related_payment_id,
        expected_amount=anomaly.expected_amount,
        observed_amount=anomaly.observed_amount,
        currency=anomaly.currency,
        details=anomaly.details,
        created_at=anomaly.created_at,
        resolution=AnomalyResolutionRead(
            id=resolution.id,
            reason=resolution.reason,
            resolved_by_user_id=resolution.resolved_by_user_id,
            resolved_at=resolution.resolved_at,
        ),
    )

    dump = schema.model_dump(mode="json")
    assert dump["status"] == "RESOLVED"
    assert dump["resolution"] is not None
    assert dump["resolution"]["id"] == str(resolution.id)
    assert dump["resolution"]["reason"] == "Documented after audit call."


@pytest.mark.anyio
async def test_resolve_use_case_invalid_reason_raises() -> None:
    session = AsyncMock()
    use_case = ResolveReconciliationAnomaly(session)

    with pytest.raises(InvalidResolutionReasonError):
        await use_case.execute(
            business_id=uuid4(),
            actor_user_id=uuid4(),
            shift_id=uuid4(),
            anomaly_id=uuid4(),
            reason="   ",
            idempotency_key="key-1",
            request_id="req-1",
        )


@pytest.mark.anyio
async def test_resolve_use_case_anomaly_not_found_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    session = AsyncMock()
    use_case = ResolveReconciliationAnomaly(session)
    monkeypatch.setattr(
        "recon_api.modules.reconciliation.application.use_cases.find_completed_command",
        AsyncMock(return_value=None),
    )
    use_case._repository.get_anomaly_for_resolution = AsyncMock(  # type: ignore[method-assign]
        side_effect=ReconciliationAnomalyNotFoundError(uuid4())
    )

    with pytest.raises(ReconciliationAnomalyNotFoundError):
        await use_case.execute(
            business_id=uuid4(),
            actor_user_id=uuid4(),
            shift_id=uuid4(),
            anomaly_id=uuid4(),
            reason="Valid human reason",
            idempotency_key="key-1",
            request_id="req-1",
        )


@pytest.mark.anyio
async def test_resolve_use_case_already_resolved_raises_conflict(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = AsyncMock()
    use_case = ResolveReconciliationAnomaly(session)
    anomaly_id = uuid4()
    mock_anomaly_rec = MagicMock(spec=ReconciliationAnomalyRecord)
    mock_resolution_rec = MagicMock(spec=ReconciliationAnomalyResolutionRecord)

    monkeypatch.setattr(
        "recon_api.modules.reconciliation.application.use_cases.find_completed_command",
        AsyncMock(return_value=None),
    )
    use_case._repository.get_anomaly_for_resolution = AsyncMock(  # type: ignore[method-assign]
        return_value=(mock_anomaly_rec, mock_resolution_rec)
    )

    with pytest.raises(AnomalyAlreadyResolvedError):
        await use_case.execute(
            business_id=uuid4(),
            actor_user_id=uuid4(),
            shift_id=uuid4(),
            anomaly_id=anomaly_id,
            reason="Another resolution attempt",
            idempotency_key="key-2",
            request_id="req-2",
        )
