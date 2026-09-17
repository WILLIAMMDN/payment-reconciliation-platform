"""Transactional reconciliation command and tenant-safe snapshot queries."""

from collections import Counter
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.reconciliation.domain.detector import detect_anomalies
from recon_api.modules.reconciliation.domain.entities import (
    ReconciliationAnomaly,
    ReconciliationAnomalyResolution,
    ReconciliationRun,
)
from recon_api.modules.reconciliation.domain.enums import (
    ReconciliationAnomalyStatus,
    ReconciliationAnomalyType,
    ReconciliationRunStatus,
)
from recon_api.modules.reconciliation.domain.errors import (
    AnomalyAlreadyResolvedError,
    InvalidResolutionReasonError,
    ReconciliationNotFoundError,
)
from recon_api.modules.reconciliation.infrastructure.repository import (
    SqlAlchemyReconciliationRepository,
)


def _timestamp(value: datetime) -> str:
    normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return normalized.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _money(value: Any) -> str | None:
    return f"{value:.4f}" if value is not None else None


def reconciliation_summary(
    anomalies: tuple[ReconciliationAnomaly, ...],
    *,
    cash_close_difference: Any,
) -> dict[str, Any]:
    """Build non-causal counts and optional immutable cash-close context."""
    open_anomalies = [a for a in anomalies if a.status == ReconciliationAnomalyStatus.OPEN]
    counts = Counter(anomaly.type for anomaly in open_anomalies)
    return {
        "total_open_anomalies": len(open_anomalies),
        "counts_by_type": {
            anomaly_type.value: counts[anomaly_type] for anomaly_type in ReconciliationAnomalyType
        },
        "cash_close_difference": _money(cash_close_difference),
    }


def reconciliation_run_response(
    run: ReconciliationRun,
    anomalies: tuple[ReconciliationAnomaly, ...],
) -> dict[str, Any]:
    """Serialize the exact response persisted for command replay."""
    return {
        "id": str(run.id),
        "business_id": str(run.business_id),
        "shift_id": str(run.shift_id),
        "status": run.status.value,
        "started_at": _timestamp(run.started_at),
        "completed_at": _timestamp(run.completed_at) if run.completed_at else None,
        "created_by_user_id": str(run.created_by_user_id),
        "created_at": _timestamp(run.created_at),
        "summary": reconciliation_summary(
            anomalies,
            cash_close_difference=run.cash_close_difference,
        ),
    }


def anomaly_resolution_response(resolution: ReconciliationAnomalyResolution) -> dict[str, Any]:
    """Serialize one anomaly resolution for read-model presentation."""
    return {
        "id": str(resolution.id),
        "reason": resolution.reason,
        "resolved_by_user_id": str(resolution.resolved_by_user_id),
        "resolved_at": _timestamp(resolution.resolved_at),
    }


def persisted_resolution_response(
    resolution: ReconciliationAnomalyResolution,
) -> dict[str, Any]:
    """Serialize the persisted anomaly resolution for command response."""
    return {
        "id": str(resolution.id),
        "business_id": str(resolution.business_id),
        "shift_id": str(resolution.shift_id),
        "reconciliation_run_id": str(resolution.reconciliation_run_id),
        "anomaly_id": str(resolution.anomaly_id),
        "resolved_by_user_id": str(resolution.resolved_by_user_id),
        "reason": resolution.reason,
        "resolved_at": _timestamp(resolution.resolved_at),
        "created_at": _timestamp(resolution.created_at),
    }


def anomaly_response(anomaly: ReconciliationAnomaly) -> dict[str, Any]:
    """Serialize one anomaly without leaking evidence content or credentials."""
    return {
        "id": str(anomaly.id),
        "type": anomaly.type.value,
        "status": anomaly.status.value,
        "sale_id": str(anomaly.sale_id) if anomaly.sale_id else None,
        "payment_id": str(anomaly.payment_id) if anomaly.payment_id else None,
        "related_payment_id": (
            str(anomaly.related_payment_id) if anomaly.related_payment_id else None
        ),
        "expected_amount": _money(anomaly.expected_amount),
        "observed_amount": _money(anomaly.observed_amount),
        "currency": anomaly.currency,
        "details": anomaly.details,
        "created_at": _timestamp(anomaly.created_at),
        "resolution": (
            anomaly_resolution_response(anomaly.resolution)
            if anomaly.resolution is not None
            else None
        ),
    }


class RunShiftReconciliation:
    """Create one atomic, idempotent, explainable Shift anomaly snapshot."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repository = SqlAlchemyReconciliationRepository(session)

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        shift_id: UUID,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="RUN_SHIFT_RECONCILIATION",
            target_id=str(shift_id),
            actor_user_id=actor_user_id,
            payload={"shift_id": str(shift_id)},
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        source = await self._repository.load_source_snapshot(
            business_id=business_id,
            shift_id=shift_id,
        )
        # A concurrent retry can complete while this request waits for the Shift lock.
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        started_at = datetime.now(UTC)
        run_record = await self._repository.create_run(
            ReconciliationRun(
                id=uuid4(),
                business_id=business_id,
                shift_id=shift_id,
                status=ReconciliationRunStatus.RUNNING,
                started_at=started_at,
                completed_at=None,
                created_by_user_id=actor_user_id,
                request_id=request_id,
                cash_close_difference=source.cash_close_difference,
                created_at=started_at,
            )
        )
        drafts = detect_anomalies(source)
        completed_at = datetime.now(UTC)
        anomalies = await self._repository.add_anomalies(
            run=run_record,
            drafts=drafts,
            created_at=completed_at,
        )
        run = await self._repository.complete_run(run_record, completed_at=completed_at)
        body = reconciliation_run_response(run, anomalies)
        event_payload: dict[str, object] = {
            "business_id": str(business_id),
            "shift_id": str(shift_id),
            "reconciliation_run_id": str(run.id),
            "anomaly_count": len(anomalies),
        }
        self._session.add_all(
            [
                AuditEventRecord(
                    business_id=business_id,
                    actor_user_id=actor_user_id,
                    actor_type="USER",
                    entity_type="ReconciliationRun",
                    entity_id=run.id,
                    action="RECONCILIATION_COMPLETED",
                    occurred_at=completed_at,
                    request_id=request_id,
                    before_json=None,
                    after_json=event_payload,
                ),
                OutboxEventRecord(
                    business_id=business_id,
                    event_type="reconciliation.completed",
                    aggregate_type="ReconciliationRun",
                    aggregate_id=run.id,
                    payload=event_payload,
                    occurred_at=completed_at,
                ),
            ]
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="ReconciliationRun",
            result_entity_id=run.id,
        )
        await self._session.flush()
        return body


class ReconciliationQueries:
    """Read only the latest completed snapshot inside the active Business."""

    def __init__(self, session: AsyncSession) -> None:
        self._repository = SqlAlchemyReconciliationRepository(session)

    async def latest(self, *, business_id: UUID, shift_id: UUID) -> dict[str, Any]:
        run, anomalies = await self._latest_snapshot(
            business_id=business_id,
            shift_id=shift_id,
        )
        return reconciliation_run_response(run, anomalies)

    async def current_anomalies(self, *, business_id: UUID, shift_id: UUID) -> dict[str, Any]:
        run, anomalies = await self._latest_snapshot(
            business_id=business_id,
            shift_id=shift_id,
        )
        return {
            "reconciliation_run_id": str(run.id),
            "shift_id": str(run.shift_id),
            "summary": reconciliation_summary(
                anomalies,
                cash_close_difference=run.cash_close_difference,
            ),
            "anomalies": [anomaly_response(anomaly) for anomaly in anomalies],
        }

    async def _latest_snapshot(
        self, *, business_id: UUID, shift_id: UUID
    ) -> tuple[ReconciliationRun, tuple[ReconciliationAnomaly, ...]]:
        run = await self._repository.get_latest_completed(
            business_id=business_id,
            shift_id=shift_id,
        )
        if run is None:
            raise ReconciliationNotFoundError
        anomalies = await self._repository.list_anomalies(
            business_id=business_id,
            run_id=run.id,
        )
        return run, anomalies


class ResolveReconciliationAnomaly:
    """Atomically record human resolution of a detected shift anomaly."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._repository = SqlAlchemyReconciliationRepository(session)

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        shift_id: UUID,
        anomaly_id: UUID,
        reason: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        trimmed_reason = reason.strip()
        if len(trimmed_reason) < 3 or len(trimmed_reason) > 500:
            raise InvalidResolutionReasonError()

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="RESOLVE_RECONCILIATION_ANOMALY",
            target_id=str(anomaly_id),
            actor_user_id=actor_user_id,
            payload={"shift_id": str(shift_id), "reason": trimmed_reason},
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        anomaly_rec, existing_resolution = await self._repository.get_anomaly_for_resolution(
            business_id=business_id,
            shift_id=shift_id,
            anomaly_id=anomaly_id,
        )

        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        if existing_resolution is not None:
            raise AnomalyAlreadyResolvedError(anomaly_id)

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        now = datetime.now(UTC)
        resolution_id = uuid4()
        try:
            resolution_record = await self._repository.create_resolution(
                resolution_id=resolution_id,
                business_id=business_id,
                shift_id=shift_id,
                reconciliation_run_id=anomaly_rec.reconciliation_run_id,
                anomaly_id=anomaly_id,
                resolved_by_user_id=actor_user_id,
                reason=trimmed_reason,
                resolved_at=now,
            )
            resolution = resolution_record.to_entity()
            body = persisted_resolution_response(resolution)

            event_payload: dict[str, object] = {
                "business_id": str(business_id),
                "shift_id": str(shift_id),
                "reconciliation_run_id": str(anomaly_rec.reconciliation_run_id),
                "anomaly_id": str(anomaly_id),
                "resolution_id": str(resolution.id),
                "resolved_by_user_id": str(actor_user_id),
                "reason": trimmed_reason,
                "resolved_at": _timestamp(now),
            }
            self._session.add_all(
                [
                    AuditEventRecord(
                        business_id=business_id,
                        actor_user_id=actor_user_id,
                        actor_type="USER",
                        entity_type="ReconciliationAnomalyResolution",
                        entity_id=resolution.id,
                        action="RECONCILIATION_ANOMALY_RESOLVED",
                        occurred_at=now,
                        request_id=request_id,
                        before_json={
                            "anomaly_id": str(anomaly_id),
                            "status": "OPEN",
                        },
                        after_json=event_payload,
                    ),
                    OutboxEventRecord(
                        business_id=business_id,
                        event_type="reconciliation.anomaly_resolved",
                        aggregate_type="ReconciliationAnomalyResolution",
                        aggregate_id=resolution.id,
                        payload=event_payload,
                        occurred_at=now,
                    ),
                ]
            )
            await complete_command(
                self._session,
                record_id=decision.record_id,
                response_status=201,
                response_body=body,
                result_entity_type="ReconciliationAnomalyResolution",
                result_entity_id=resolution.id,
            )
            await self._session.flush()
            return body
        except IntegrityError as exc:
            if "uq_reconciliation_anomaly_resolutions_anomaly_id" in str(exc):
                raise AnomalyAlreadyResolvedError(anomaly_id) from exc
            raise
