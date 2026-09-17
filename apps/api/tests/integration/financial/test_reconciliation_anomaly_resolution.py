"""Comprehensive real PostgreSQL integration tests for reconciliation anomaly resolution."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole, BusinessWorkflowMode
from recon_api.modules.businesses.infrastructure.models import (
    BusinessRecord,
    MembershipRecord,
)
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentRecord,
)
from recon_api.modules.reconciliation.application.use_cases import (
    ResolveReconciliationAnomaly,
    RunShiftReconciliation,
)
from recon_api.modules.reconciliation.domain.errors import AnomalyAlreadyResolvedError
from recon_api.modules.reconciliation.infrastructure.models import (
    ReconciliationAnomalyRecord,
    ReconciliationAnomalyResolutionRecord,
)
from recon_api.modules.reconciliation.infrastructure.repository import (
    SqlAlchemyReconciliationRepository,
)
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class AnomalyTestEnv:
    business: BusinessRecord
    owner: UserRecord
    admin: UserRecord
    worker: UserRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _setup_env(
    session: AsyncSession,
    name: str,
    *,
    workflow_mode: str = BusinessWorkflowMode.FULL.value,
) -> AnomalyTestEnv:
    owner = UserRecord()
    admin = UserRecord()
    worker = UserRecord()
    business = BusinessRecord(
        name=f"{name}-{uuid4().hex[:8]}",
        currency="PEN",
        workflow_mode=workflow_mode,
    )
    session.add_all([owner, admin, worker, business])
    await session.flush()

    session.add_all(
        [
            MembershipRecord(
                business_id=business.id,
                user_id=owner.id,
                role=BusinessRole.OWNER,
            ),
            MembershipRecord(
                business_id=business.id,
                user_id=admin.id,
                role=BusinessRole.ADMIN,
            ),
            MembershipRecord(
                business_id=business.id,
                user_id=worker.id,
                role=BusinessRole.WORKER,
            ),
        ]
    )
    branch = BranchRecord(business_id=business.id, name=f"{name} branch")
    session.add(branch)
    await session.flush()

    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name=f"{name} register",
        code=f"REG-{uuid4().hex[:8]}",
    )
    session.add(register)
    await session.flush()

    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=owner.id,
        opening_cash=Decimal("100.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()

    return AnomalyTestEnv(business, owner, admin, worker, branch, register, shift)


async def _create_shift_with_anomalies(
    session: AsyncSession,
    env: AnomalyTestEnv,
) -> None:
    now = datetime.now(UTC)
    sale = SaleRecord(
        business_id=env.business.id,
        branch_id=env.branch.id,
        register_id=env.register.id,
        shift_id=env.shift.id,
        created_by_user_id=env.owner.id,
        sale_number=f"SALE-{uuid4().hex[:8]}",
        total_amount=Decimal("100.00"),
        currency="PEN",
        status="RECORDED",
        occurred_at=now,
        created_at=now,
    )
    payment = PaymentRecord(
        business_id=env.business.id,
        shift_id=env.shift.id,
        source="QADRA_SALE",
        method="CASH",
        amount=Decimal("50.00"),
        currency="PEN",
        verification_status="RECORDED",
        duplicate_status="NONE",
        created_by_user_id=env.owner.id,
        occurred_at=now,
        created_at=now,
    )
    session.add_all([sale, payment])
    await session.flush()

    allocation = PaymentAllocationRecord(
        business_id=env.business.id,
        payment_id=payment.id,
        sale_id=sale.id,
        allocated_amount=Decimal("50.00"),
        currency="PEN",
    )
    session.add(allocation)
    await session.flush()


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(
    business_id: UUID,
    user_id: UUID,
    key: str | None = None,
) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(business_id),
        "X-Development-User-Id": str(user_id),
        "X-Request-Id": f"request-{uuid4().hex[:12]}",
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


async def test_full_anomaly_resolution_lifecycle(business_session: AsyncSession) -> None:
    """Validate OWNER/ADMIN resolve, WORKER/DIGITAL_ONLY deny, replay, audit, read models."""
    env = await _setup_env(business_session, "lifecycle")
    await _create_shift_with_anomalies(business_session, env)

    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Run reconciliation
        run_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env.business.id, env.owner.id, "run-key-1"),
        )
        assert run_res.status_code == 201
        run_data = run_res.json()
        run_id = UUID(run_data["id"])
        assert run_data["summary"]["total_open_anomalies"] == 1
        assert run_data["summary"]["counts_by_type"]["PAYMENT_AMOUNT_MISMATCH"] == 1

        # 2. Get current anomalies - check status OPEN and resolution None
        anomalies_res = await client.get(
            f"/api/v1/shifts/{env.shift.id}/anomalies",
            headers=_headers(env.business.id, env.owner.id),
        )
        assert anomalies_res.status_code == 200
        anomalies_data = anomalies_res.json()["anomalies"]
        assert len(anomalies_data) >= 1
        target_anomaly = anomalies_data[0]
        anomaly_id = UUID(target_anomaly["id"])
        assert target_anomaly["status"] == "OPEN"
        assert target_anomaly["resolution"] is None

        # 3. WORKER attempt -> 403 Forbidden
        worker_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.worker.id, "worker-key"),
            json={"reason": "Intento de resolver por cajero sin permiso"},
        )
        assert worker_res.status_code == 403
        assert worker_res.json()["application_code"] == "permission_denied"

        # 4. Reason validation: empty, whitespace, too short
        bad_reason_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, "bad-reason-1"),
            json={"reason": "  "},
        )
        assert bad_reason_res.status_code == 422

        too_short_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, "bad-reason-2"),
            json={"reason": "ab"},
        )
        assert too_short_res.status_code == 422

        # 5. Wrong shift -> 404
        other_shift_id = uuid4()
        wrong_shift_res = await client.post(
            f"/api/v1/shifts/{other_shift_id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, "wrong-shift-key"),
            json={"reason": "Resolución con shift erróneo"},
        )
        assert wrong_shift_res.status_code == 404

        # 6. Nonexistent anomaly -> 404
        nonexistent_anomaly_id = uuid4()
        nonexistent_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{nonexistent_anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, "nonexistent-key"),
            json={"reason": "Resolución de anomalía inexistente"},
        )
        assert nonexistent_res.status_code == 404

        # 7. Cross-tenant isolation -> Tenant B trying to resolve Tenant A anomaly -> 404
        env_b = await _setup_env(business_session, "tenant-b")
        cross_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env_b.business.id, env_b.owner.id, "cross-key"),
            json={"reason": "Cross-tenant intrusion attempt"},
        )
        assert cross_res.status_code == 404

        # 8. Happy path resolution by OWNER (testing trim whitespace)
        resolve_key = "owner-resolve-key-1"
        valid_reason = "  Diferencia revisada con el cliente Juan Perez, boleta #00123 manual.  "
        resolve_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, resolve_key),
            json={"reason": valid_reason},
        )
        assert resolve_res.status_code == 201
        res_body = resolve_res.json()
        assert res_body["anomaly_id"] == str(anomaly_id)
        assert res_body["business_id"] == str(env.business.id)
        assert res_body["shift_id"] == str(env.shift.id)
        assert res_body["reconciliation_run_id"] == str(run_id)
        assert res_body["resolved_by_user_id"] == str(env.owner.id)
        assert res_body["reason"] == valid_reason.strip()
        resolution_id = UUID(res_body["id"])

        # 9. Idempotent replay: exact same key + same reason -> 201 with identical body
        replay_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, resolve_key),
            json={"reason": valid_reason},
        )
        assert replay_res.status_code == 201
        assert replay_res.json() == res_body

        # 10. Same key + different reason -> 409 Conflict
        key_conflict_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, resolve_key),
            json={"reason": "Different reason with same idempotency key"},
        )
        assert key_conflict_res.status_code == 409
        assert key_conflict_res.json()["application_code"] == "idempotency_conflict"

        # 11. Different key after resolution -> 409 Conflict (anomaly_already_resolved)
        diff_key_conflict_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.owner.id, "different-key-after"),
            json={"reason": "Attempt to resolve an already resolved anomaly"},
        )
        assert diff_key_conflict_res.status_code == 409
        assert diff_key_conflict_res.json()["application_code"] == "anomaly_already_resolved"

        # 12. Read model updated: GET /anomalies returns status RESOLVED with resolution object
        anomalies_after = await client.get(
            f"/api/v1/shifts/{env.shift.id}/anomalies",
            headers=_headers(env.business.id, env.owner.id),
        )
        assert anomalies_after.status_code == 200
        anomalies_after_data = anomalies_after.json()
        assert anomalies_after_data["summary"]["total_open_anomalies"] == 0
        anomaly_resolved = next(
            a for a in anomalies_after_data["anomalies"] if a["id"] == str(anomaly_id)
        )
        assert anomaly_resolved["status"] == "RESOLVED"
        assert anomaly_resolved["resolution"] is not None
        assert anomaly_resolved["resolution"]["id"] == str(resolution_id)
        assert anomaly_resolved["resolution"]["reason"] == valid_reason.strip()
        assert anomaly_resolved["resolution"]["resolved_by_user_id"] == str(env.owner.id)

        # 13. Read model updated: GET /reconciliation/latest excludes resolved from open counts
        latest_res = await client.get(
            f"/api/v1/shifts/{env.shift.id}/reconciliation/latest",
            headers=_headers(env.business.id, env.owner.id),
        )
        assert latest_res.status_code == 200
        latest_data = latest_res.json()
        assert latest_data["summary"]["total_open_anomalies"] == 0
        assert latest_data["summary"]["counts_by_type"]["PAYMENT_AMOUNT_MISMATCH"] == 0

        # 14. Audit and Outbox persistence verification
        audit_records = (
            await business_session.scalars(
                select(AuditEventRecord).where(
                    AuditEventRecord.business_id == env.business.id,
                    AuditEventRecord.action == "RECONCILIATION_ANOMALY_RESOLVED",
                )
            )
        ).all()
        assert len(audit_records) == 1
        audit_record = audit_records[0]
        assert audit_record.entity_id == resolution_id
        assert audit_record.actor_user_id == env.owner.id
        assert audit_record.after_json["reason"] == valid_reason.strip()

        outbox_records = (
            await business_session.scalars(
                select(OutboxEventRecord).where(
                    OutboxEventRecord.business_id == env.business.id,
                    OutboxEventRecord.event_type == "reconciliation.anomaly_resolved",
                )
            )
        ).all()
        assert len(outbox_records) == 1
        outbox_record = outbox_records[0]
        assert outbox_record.aggregate_id == resolution_id
        assert outbox_record.payload["anomaly_id"] == str(anomaly_id)

        # 15. Financial immutability verification: source records unchanged
        anomaly_db = await business_session.scalar(
            select(ReconciliationAnomalyRecord).where(ReconciliationAnomalyRecord.id == anomaly_id)
        )
        assert anomaly_db is not None
        assert anomaly_db.status == "OPEN"  # Database column in immutable anomaly row stays OPEN

        sales = (
            await business_session.scalars(
                select(SaleRecord).where(SaleRecord.business_id == env.business.id)
            )
        ).all()
        assert len(sales) == 1
        assert sales[0].status == "RECORDED"
        assert sales[0].total_amount == Decimal("100.00")

        payments = (
            await business_session.scalars(
                select(PaymentRecord).where(PaymentRecord.business_id == env.business.id)
            )
        ).all()
        assert len(payments) == 1
        assert payments[0].amount == Decimal("50.00")

        # 16. Fresh reconciliation run creates new OPEN anomalies without mutating historical ones
        fresh_run_res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env.business.id, env.owner.id, "run-key-2"),
        )
        assert fresh_run_res.status_code == 201
        fresh_run_data = fresh_run_res.json()
        assert fresh_run_data["id"] != str(run_id)
        assert fresh_run_data["summary"]["total_open_anomalies"] == 1
        assert fresh_run_data["summary"]["counts_by_type"]["PAYMENT_AMOUNT_MISMATCH"] == 1

        # The new run's latest anomaly is OPEN
        anomalies_run2 = (
            await client.get(
                f"/api/v1/shifts/{env.shift.id}/anomalies",
                headers=_headers(env.business.id, env.owner.id),
            )
        ).json()["anomalies"]
        assert len(anomalies_run2) == 1
        assert anomalies_run2[0]["status"] == "OPEN"
        assert anomalies_run2[0]["resolution"] is None


async def test_admin_can_resolve_anomaly(business_session: AsyncSession) -> None:
    """ADMIN role is allowed to resolve reconciliation anomalies."""
    env = await _setup_env(business_session, "admin-perm")
    await _create_shift_with_anomalies(business_session, env)

    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Run reconciliation as owner
        await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env.business.id, env.owner.id, "admin-test-run"),
        )
        anomalies = (
            await client.get(
                f"/api/v1/shifts/{env.shift.id}/anomalies",
                headers=_headers(env.business.id, env.admin.id),
            )
        ).json()["anomalies"]
        anomaly_id = anomalies[0]["id"]

        # Admin resolves
        admin_resolve = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{anomaly_id}/resolve",
            headers=_headers(env.business.id, env.admin.id, "admin-resolve-key"),
            json={"reason": "Supervisado y resuelto por administrador"},
        )
        assert admin_resolve.status_code == 201
        assert admin_resolve.json()["resolved_by_user_id"] == str(env.admin.id)


async def test_digital_only_mode_denies_resolution(business_session: AsyncSession) -> None:
    """Businesses in DIGITAL_ONLY mode do not have access to shift anomaly resolution."""
    env = await _setup_env(
        business_session,
        "dig-only",
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY.value,
    )

    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.post(
            f"/api/v1/shifts/{env.shift.id}/anomalies/{uuid4()}/resolve",
            headers=_headers(env.business.id, env.owner.id, "dig-key"),
            json={"reason": "Attempting shift anomaly in digital only"},
        )
        assert res.status_code == 403
        assert res.json()["application_code"] == "permission_denied"


async def test_concurrent_double_resolution(database: Database) -> None:
    """Two concurrent requests resolving the same anomaly: exactly ONE wins; other gets 409."""
    async with database.transaction() as session:
        env = await _setup_env(session, "concurrency")
        await _create_shift_with_anomalies(session, env)
        rec_result = await RunShiftReconciliation(session).execute(
            business_id=env.business.id,
            actor_user_id=env.owner.id,
            shift_id=env.shift.id,
            idempotency_key="concurrent-run",
            request_id="req-concurrent-run",
        )
        anomalies = await SqlAlchemyReconciliationRepository(session).list_anomalies(
            business_id=env.business.id,
            run_id=UUID(str(rec_result["id"])),
        )
        target_anomaly = anomalies[0]

    results: list[dict[str, object] | Exception] = []

    async def _attempt_resolve(key: str, reason: str) -> None:
        try:
            async with database.transaction() as session:
                use_case = ResolveReconciliationAnomaly(session)
                res = await use_case.execute(
                    business_id=env.business.id,
                    actor_user_id=env.owner.id,
                    shift_id=env.shift.id,
                    anomaly_id=target_anomaly.id,
                    reason=reason,
                    idempotency_key=key,
                    request_id=f"req-{key}",
                )
                results.append(res)
        except Exception as exc:
            results.append(exc)

    await asyncio.gather(
        _attempt_resolve("concurrent-key-1", "Resolution by actor A"),
        _attempt_resolve("concurrent-key-2", "Resolution by actor B"),
    )

    successes = [r for r in results if isinstance(r, dict)]
    conflicts = [r for r in results if isinstance(r, AnomalyAlreadyResolvedError)]

    assert len(successes) == 1
    assert len(conflicts) == 1

    # Verify in database exactly one resolution exists
    async with database.transaction() as session:
        resolutions = (
            await session.scalars(
                select(ReconciliationAnomalyResolutionRecord).where(
                    ReconciliationAnomalyResolutionRecord.business_id == env.business.id,
                    ReconciliationAnomalyResolutionRecord.anomaly_id == target_anomaly.id,
                )
            )
        ).all()
        assert len(resolutions) == 1
