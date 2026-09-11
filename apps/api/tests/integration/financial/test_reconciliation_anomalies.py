"""PostgreSQL integration coverage for VS03-001 reconciliation snapshots."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.closing.infrastructure.models import CashCloseRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.reconciliation.application.use_cases import RunShiftReconciliation
from recon_api.modules.reconciliation.infrastructure.models import (
    ReconciliationAnomalyRecord,
    ReconciliationRunRecord,
)
from recon_api.modules.reconciliation.infrastructure.repository import (
    SqlAlchemyReconciliationRepository,
)
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


class _Unset:
    """Sentinel allowing tests to distinguish no review from an explicit null review."""


_UNSET = _Unset()


@dataclass(frozen=True, slots=True)
class ReconciliationEnvironment:
    business: BusinessRecord
    user: UserRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _environment(session: AsyncSession, name: str) -> ReconciliationEnvironment:
    user = UserRecord()
    business = BusinessRecord(name=f"{name}-{uuid4().hex[:8]}", currency="PEN")
    session.add_all([user, business])
    await session.flush()
    session.add(
        MembershipRecord(
            business_id=business.id,
            user_id=user.id,
            role=BusinessRole.OWNER,
        )
    )
    branch = BranchRecord(business_id=business.id, name=f"{name} branch")
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name=f"{name} register",
        code=f"REC-{uuid4().hex[:10]}",
    )
    session.add(register)
    await session.flush()
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=user.id,
        opening_cash=Decimal("0.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    return ReconciliationEnvironment(business, user, branch, register, shift)


async def _sale(
    session: AsyncSession,
    env: ReconciliationEnvironment,
    amount: str,
) -> SaleRecord:
    now = datetime.now(UTC)
    sale = SaleRecord(
        business_id=env.business.id,
        branch_id=env.branch.id,
        register_id=env.register.id,
        shift_id=env.shift.id,
        created_by_user_id=env.user.id,
        sale_number=f"REC-{uuid4().hex}",
        total_amount=Decimal(amount),
        currency="PEN",
        status="RECORDED",
        occurred_at=now,
        created_at=now,
    )
    session.add(sale)
    await session.flush()
    return sale


async def _payment(
    session: AsyncSession,
    env: ReconciliationEnvironment,
    *,
    amount: str,
    sale: SaleRecord | None,
    allocated_amount: str | None = None,
    method: str = "YAPE",
    duplicate_status: str = "NONE",
) -> PaymentRecord:
    now = datetime.now(UTC)
    payment = PaymentRecord(
        business_id=env.business.id,
        shift_id=env.shift.id,
        created_by_user_id=env.user.id,
        method=method,
        amount=Decimal(amount),
        currency="PEN",
        verification_status="RECORDED",
        duplicate_status=duplicate_status,
        occurred_at=now,
        created_at=now,
    )
    session.add(payment)
    await session.flush()
    if sale is not None:
        session.add(
            PaymentAllocationRecord(
                payment_id=payment.id,
                business_id=env.business.id,
                sale_id=sale.id,
                allocated_amount=Decimal(allocated_amount or amount),
                currency="PEN",
            )
        )
        await session.flush()
    return payment


def _fields(method: str | None) -> dict[str, object]:
    def field(value: str | None) -> dict[str, object] | None:
        return {"value": value, "confidence": 91} if value is not None else None

    return {
        "payment_method": field(method),
        "amount": field("20.00"),
        "currency": field("PEN"),
        "operation_code": field("OP-REC"),
        "recipient": field("Bodega"),
        "occurred_at": field("2026-09-10T20:00:00Z"),
    }


async def _evidence(
    session: AsyncSession,
    env: ReconciliationEnvironment,
    payment: PaymentRecord,
    *,
    ocr_method: str | None,
    reviewed_method: str | _Unset | None = _UNSET,
) -> None:
    now = datetime.now(UTC)
    evidence = PaymentEvidenceRecord(
        business_id=env.business.id,
        payment_id=payment.id,
        storage_key=f"business/{env.business.id}/payments/{payment.id}/evidence/{uuid4()}",
        sha256=uuid4().hex * 2,
        mime_type="image/png",
        size_bytes=64,
        evidence_type="PAYMENT_RECEIPT",
        capture_source="FILE",
        status="REVIEWED" if not isinstance(reviewed_method, _Unset) else "EXTRACTED",
        captured_at=now,
        created_at=now,
    )
    session.add(evidence)
    await session.flush()
    extraction = PaymentEvidenceExtractionRecord(
        business_id=env.business.id,
        evidence_id=evidence.id,
        engine="test",
        engine_version="1",
        status="EXTRACTED",
        attempts=1,
        raw_text="must never enter anomaly details",
        fields_json=_fields(ocr_method),
        overall_confidence=91,
        error_code=None,
        started_at=now,
        completed_at=now,
        created_at=now,
    )
    session.add(extraction)
    await session.flush()
    if not isinstance(reviewed_method, _Unset):
        effective = {
            name: {
                "value": reviewed_method if name == "payment_method" else value["value"],
                "source": "HUMAN_REVIEW" if name == "payment_method" else "OCR",
                "ocr_confidence": value["confidence"],
            }
            for name, value in _fields(ocr_method).items()
            if isinstance(value, dict)
        }
        session.add(
            PaymentEvidenceReviewRecord(
                business_id=env.business.id,
                evidence_id=evidence.id,
                extraction_id=extraction.id,
                revision=1,
                reviewed_by_user_id=env.user.id,
                corrections_json={"payment_method": reviewed_method},
                effective_fields_json=effective,
                reason="Correct detected method",
                created_at=now,
            )
        )
        await session.flush()


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(env: ReconciliationEnvironment, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
        "X-Request-Id": f"request-{env.business.id.hex[:12]}",
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


async def test_all_rules_effective_method_precedence_and_tenant_safe_reads(
    business_session: AsyncSession,
) -> None:
    env = await _environment(business_session, "rules")
    other = await _environment(business_session, "other")

    await _sale(business_session, env, "10.00")
    paid_sale = await _sale(business_session, env, "20.00")
    paid = await _payment(business_session, env, amount="20.00", sale=paid_sale)
    await _evidence(business_session, env, paid, ocr_method="PLIN")

    mismatch_sale = await _sale(business_session, env, "30.00")
    mismatch = await _payment(
        business_session,
        env,
        amount="25.00",
        sale=mismatch_sale,
        allocated_amount="25.00",
    )
    await _evidence(business_session, env, mismatch, ocr_method="YAPE")
    await _payment(business_session, env, amount="40.00", sale=None)

    possible_sale = await _sale(business_session, env, "50.00")
    possible = await _payment(
        business_session,
        env,
        amount="50.00",
        sale=possible_sale,
        duplicate_status="POSSIBLE_DUPLICATE",
    )
    await _evidence(
        business_session,
        env,
        possible,
        ocr_method="PLIN",
        reviewed_method="YAPE",
    )
    related_sale = await _sale(business_session, env, "50.00")
    related = await _payment(business_session, env, amount="50.00", sale=related_sale)
    await _evidence(business_session, env, related, ocr_method="UNKNOWN")
    payment_a_id, payment_b_id = sorted((possible.id, related.id), key=str)
    business_session.add(
        PaymentDuplicateCandidateRecord(
            business_id=env.business.id,
            payment_a_id=payment_a_id,
            payment_b_id=payment_b_id,
            detected_by="AUTOMATIC_BASIC_V1",
            signals_json=["IDENTICAL_EVIDENCE_SHA"],
            status="ACTIVE",
            created_at=datetime.now(UTC),
            updated_at=datetime.now(UTC),
        )
    )

    confirmed_sale = await _sale(business_session, env, "60.00")
    confirmed = await _payment(
        business_session,
        env,
        amount="60.00",
        sale=confirmed_sale,
        duplicate_status="CONFIRMED_DUPLICATE",
    )
    await _evidence(
        business_session,
        env,
        confirmed,
        ocr_method="YAPE",
        reviewed_method="PLIN",
    )
    close = CashCloseRecord(
        business_id=env.business.id,
        shift_id=env.shift.id,
        currency="PEN",
        opening_cash=Decimal("0.00"),
        cash_payments=Decimal("0.00"),
        net_cash_in=Decimal("0.00"),
        net_payouts=Decimal("0.00"),
        net_cash_drops=Decimal("0.00"),
        cash_refunds=Decimal("0.00"),
        expected_cash=Decimal("0.00"),
        observed_cash=Decimal("5.00"),
        difference_amount=Decimal("5.00"),
        status="DIFFERENCE",
        closed_by_user_id=env.user.id,
        closed_at=datetime.now(UTC),
        created_at=datetime.now(UTC),
    )
    business_session.add(close)
    await business_session.flush()
    original_close = (
        close.expected_cash,
        close.observed_cash,
        close.difference_amount,
        close.status,
    )

    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        missing_key = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env),
        )
        assert missing_key.status_code == 422
        assert missing_key.json()["application_code"] == "idempotency_key_required"

        response = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env, "rules-run"),
        )
        assert response.status_code == 201
        body = response.json()
        assert body["summary"] == {
            "total_open_anomalies": 7,
            "counts_by_type": {
                "SALE_WITHOUT_PAYMENT": 1,
                "PAYMENT_WITHOUT_SALE": 1,
                "POSSIBLE_DUPLICATE_PAYMENT": 1,
                "CONFIRMED_DUPLICATE_PAYMENT": 1,
                "PAYMENT_AMOUNT_MISMATCH": 1,
                "DECLARED_METHOD_MISMATCH": 2,
            },
            "cash_close_difference": "5.0000",
        }
        latest = await client.get(
            f"/api/v1/shifts/{env.shift.id}/reconciliation/latest",
            headers=_headers(env),
        )
        assert latest.status_code == 200
        assert latest.json() == body
        current = await client.get(
            f"/api/v1/shifts/{env.shift.id}/anomalies",
            headers=_headers(env),
        )
        assert current.status_code == 200
        anomalies = current.json()["anomalies"]
        assert len(anomalies) == 7
        amount_mismatch = next(
            item for item in anomalies if item["type"] == "PAYMENT_AMOUNT_MISMATCH"
        )
        assert amount_mismatch["expected_amount"] == "30.0000"
        assert amount_mismatch["observed_amount"] == "25.0000"
        method_reasons = {
            item["details"]["reason_code"]
            for item in anomalies
            if item["type"] == "DECLARED_METHOD_MISMATCH"
        }
        assert method_reasons == {
            "DECLARED_YAPE_DETECTED_PLIN",
        }
        assert all("raw_text" not in str(item) for item in anomalies)

        hidden = await client.get(
            f"/api/v1/shifts/{env.shift.id}/anomalies",
            headers=_headers(other),
        )
        assert hidden.status_code == 404
        assert hidden.json()["application_code"] == "shift_not_found"

    await business_session.refresh(close)
    await business_session.refresh(possible)
    await business_session.refresh(confirmed)
    assert (close.expected_cash, close.observed_cash, close.difference_amount, close.status) == (
        original_close
    )
    assert possible.duplicate_status == "POSSIBLE_DUPLICATE"
    assert confirmed.duplicate_status == "CONFIRMED_DUPLICATE"
    assert (
        await business_session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == env.business.id,
                AuditEventRecord.action == "RECONCILIATION_COMPLETED",
            )
        )
        == 1
    )
    assert (
        await business_session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.business_id == env.business.id,
                OutboxEventRecord.event_type == "reconciliation.completed",
            )
        )
        == 1
    )


async def test_replay_previous_snapshot_preservation_latest_and_target_conflict(
    business_session: AsyncSession,
) -> None:
    env = await _environment(business_session, "history")
    await _sale(business_session, env, "10.00")
    app = _app_using_session(business_session)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env, "history-first"),
        )
        replay = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env, "history-first"),
        )
        assert replay.json() == first.json()

        conflict = await client.post(
            f"/api/v1/shifts/{uuid4()}/reconciliation",
            headers=_headers(env, "history-first"),
        )
        assert conflict.status_code == 409
        assert conflict.json()["application_code"] == "idempotency_conflict"

        await _payment(business_session, env, amount="11.00", sale=None)
        second = await client.post(
            f"/api/v1/shifts/{env.shift.id}/reconciliation",
            headers=_headers(env, "history-second"),
        )
        assert second.status_code == 201
        assert second.json()["id"] != first.json()["id"]
        assert second.json()["summary"]["total_open_anomalies"] == 2
        latest = await client.get(
            f"/api/v1/shifts/{env.shift.id}/reconciliation/latest",
            headers=_headers(env),
        )
        assert latest.json() == second.json()

    runs = list(
        await business_session.scalars(
            select(ReconciliationRunRecord).where(
                ReconciliationRunRecord.business_id == env.business.id
            )
        )
    )
    assert len(runs) == 2
    first_count = await business_session.scalar(
        select(func.count())
        .select_from(ReconciliationAnomalyRecord)
        .where(ReconciliationAnomalyRecord.reconciliation_run_id == UUID(first.json()["id"]))
    )
    assert first_count == 1


async def _committed_empty_environment(database: Database) -> tuple[UUID, UUID, UUID]:
    async with database.transaction() as session:
        env = await _environment(session, "concurrent")
        return env.business.id, env.user.id, env.shift.id


async def test_concurrent_retry_is_one_run(database: Database) -> None:
    business_id, user_id, shift_id = await _committed_empty_environment(database)

    async def issue() -> dict[str, object]:
        async with database.transaction() as session:
            return await RunShiftReconciliation(session).execute(
                business_id=business_id,
                actor_user_id=user_id,
                shift_id=shift_id,
                idempotency_key="reconciliation-concurrent",
                request_id="request-reconciliation-concurrent",
            )

    first, second = await asyncio.gather(issue(), issue())
    assert first == second
    async with database.transaction() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(ReconciliationRunRecord)
                .where(
                    ReconciliationRunRecord.business_id == business_id,
                    ReconciliationRunRecord.shift_id == shift_id,
                )
            )
            == 1
        )


async def test_failure_rolls_back_run_anomalies_key_audit_and_outbox(
    database: Database,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    business_id, user_id, shift_id = await _committed_empty_environment(database)

    async def fail_after_run(self: SqlAlchemyReconciliationRepository, **kwargs: object) -> None:
        del self, kwargs
        raise RuntimeError("forced reconciliation failure")

    monkeypatch.setattr(SqlAlchemyReconciliationRepository, "add_anomalies", fail_after_run)
    with pytest.raises(RuntimeError, match="forced reconciliation failure"):
        async with database.transaction() as session:
            await RunShiftReconciliation(session).execute(
                business_id=business_id,
                actor_user_id=user_id,
                shift_id=shift_id,
                idempotency_key="reconciliation-rollback",
                request_id="request-reconciliation-rollback",
            )

    async with database.transaction() as session:
        for model in (
            ReconciliationRunRecord,
            ReconciliationAnomalyRecord,
            IdempotencyKeyRecord,
            AuditEventRecord,
            OutboxEventRecord,
        ):
            count = await session.scalar(
                select(func.count()).select_from(model).where(model.business_id == business_id)
            )
            assert count == 0


async def test_first_reconciliation_request_terminates_without_orphan_locks(
    database: Database,
) -> None:
    """Prove the first real API request terminates promptly, commits, and leaves no orphan locks."""
    business_id, user_id, shift_id = await _committed_empty_environment(database)
    app = create_app(Settings(environment=Environment.TEST))

    headers = {
        "X-Business-Id": str(business_id),
        "X-Development-User-Id": str(user_id),
        "X-Request-Id": "request-real-boundary-1",
        "Idempotency-Key": "reconciliation-real-boundary-1",
    }
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await asyncio.wait_for(
            client.post(f"/api/v1/shifts/{shift_id}/reconciliation", headers=headers),
            timeout=10.0,
        )
        assert response.status_code == 201
        run_data = response.json()
        assert run_data["status"] == "COMPLETED"

    # Verify no orphan locks or idle transactions remain
    async with database.transaction() as session:
        idle_transactions = await session.scalar(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = current_database() "
                "AND pid <> pg_backend_pid() "
                "AND state = 'idle in transaction'"
            )
        )
        assert idle_transactions == 0

        # Verify run was committed
        run_count = await session.scalar(
            select(func.count())
            .select_from(ReconciliationRunRecord)
            .where(ReconciliationRunRecord.id == UUID(run_data["id"]))
        )
        assert run_count == 1


async def test_concurrent_different_keys_produce_independent_runs(
    database: Database,
) -> None:
    """Prove concurrent requests with different keys produce independent runs
    without deadlock.
    """
    business_id, user_id, shift_id = await _committed_empty_environment(database)

    async def issue(key: str) -> dict[str, object]:
        async with database.transaction() as session:
            return await RunShiftReconciliation(session).execute(
                business_id=business_id,
                actor_user_id=user_id,
                shift_id=shift_id,
                idempotency_key=key,
                request_id=f"request-{key}",
            )

    first, second = await asyncio.wait_for(
        asyncio.gather(issue("key-alpha"), issue("key-beta")),
        timeout=10.0,
    )
    assert first["id"] != second["id"]
    assert first["summary"] == second["summary"]

    async with database.transaction() as session:
        runs = list(
            await session.scalars(
                select(ReconciliationRunRecord).where(
                    ReconciliationRunRecord.business_id == business_id,
                    ReconciliationRunRecord.shift_id == shift_id,
                )
            )
        )
        assert len(runs) == 2


async def test_reconciliation_cross_tenant_and_not_found(
    database: Database,
) -> None:
    """Verify tenant isolation and not-found semantics on all reconciliation endpoints."""
    biz_a, user_a, shift_a = await _committed_empty_environment(database)
    biz_b, user_b, _ = await _committed_empty_environment(database)

    app = create_app(Settings(environment=Environment.TEST))
    headers_b = {
        "X-Business-Id": str(biz_b),
        "X-Development-User-Id": str(user_b),
        "X-Request-Id": "request-tenant-b",
    }
    headers_a = {
        "X-Business-Id": str(biz_a),
        "X-Development-User-Id": str(user_a),
        "X-Request-Id": "request-tenant-a",
    }

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Cross-tenant POST
        cross_post = await client.post(
            f"/api/v1/shifts/{shift_a}/reconciliation",
            headers={**headers_b, "Idempotency-Key": "cross-post-key"},
        )
        assert cross_post.status_code == 404
        assert cross_post.json()["application_code"] == "shift_not_found"

        # Shift A has no run yet: GET latest returns 404 reconciliation_not_found
        latest_missing = await client.get(
            f"/api/v1/shifts/{shift_a}/reconciliation/latest",
            headers=headers_a,
        )
        assert latest_missing.status_code == 404
        assert latest_missing.json()["application_code"] == "reconciliation_not_found"

        # Cross-tenant GET latest
        cross_latest = await client.get(
            f"/api/v1/shifts/{shift_a}/reconciliation/latest",
            headers=headers_b,
        )
        assert cross_latest.status_code == 404
        assert cross_latest.json()["application_code"] == "shift_not_found"
