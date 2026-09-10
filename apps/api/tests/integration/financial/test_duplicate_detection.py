"""PostgreSQL integration coverage for conservative duplicate detection."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.application.duplicate_detection import BasicDuplicateDetector
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class DetectionEnvironment:
    business: BusinessRecord
    user: UserRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _create_environment(session: AsyncSession, name: str) -> DetectionEnvironment:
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
        code=f"DUP-{uuid4().hex[:10]}",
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
    return DetectionEnvironment(business, user, branch, register, shift)


def _field(value: str | None) -> dict[str, object] | None:
    return {"value": value, "confidence": 90} if value is not None else None


def _fields(
    *,
    method: str = "YAPE",
    amount: str = "50.00",
    currency: str = "PEN",
    operation_code: str | None = "OP-123",
    recipient: str | None = "Bodega Uno",
    occurred_at: datetime | None = datetime(2026, 9, 10, 20, 0, tzinfo=UTC),
) -> dict[str, object]:
    return {
        "payment_method": _field(method),
        "amount": _field(amount),
        "currency": _field(currency),
        "operation_code": _field(operation_code),
        "recipient": _field(recipient),
        "occurred_at": _field(occurred_at.isoformat()) if occurred_at else None,
    }


async def _create_payment(
    session: AsyncSession,
    env: DetectionEnvironment,
    *,
    amount: str = "50.00",
    method: str = "YAPE",
    duplicate_status: str = "NONE",
) -> PaymentRecord:
    now = datetime.now(UTC)
    sale = SaleRecord(
        business_id=env.business.id,
        branch_id=env.branch.id,
        register_id=env.register.id,
        shift_id=env.shift.id,
        created_by_user_id=env.user.id,
        sale_number=f"DUP-{uuid4().hex}",
        total_amount=Decimal(amount),
        currency="PEN",
        status="RECORDED",
        occurred_at=now,
        created_at=now,
    )
    session.add(sale)
    await session.flush()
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
    session.add(
        PaymentAllocationRecord(
            payment_id=payment.id,
            business_id=env.business.id,
            sale_id=sale.id,
            allocated_amount=Decimal(amount),
            currency="PEN",
        )
    )
    await session.flush()
    return payment


async def _add_evidence(
    session: AsyncSession,
    payment: PaymentRecord,
    *,
    sha256: str,
    fields: dict[str, object] | None = None,
) -> PaymentEvidenceRecord:
    now = datetime.now(UTC)
    evidence = PaymentEvidenceRecord(
        business_id=payment.business_id,
        payment_id=payment.id,
        storage_key=(f"business/{payment.business_id}/payments/{payment.id}/evidence/{uuid4()}"),
        sha256=sha256,
        mime_type="image/png",
        size_bytes=64,
        evidence_type="PAYMENT_RECEIPT",
        capture_source="FILE",
        status="EXTRACTED" if fields is not None else "UPLOADED",
        captured_at=now,
        created_at=now,
    )
    session.add(evidence)
    await session.flush()
    if fields is not None:
        session.add(
            PaymentEvidenceExtractionRecord(
                business_id=payment.business_id,
                evidence_id=evidence.id,
                engine="test",
                engine_version="1",
                status="EXTRACTED",
                attempts=1,
                raw_text="never used by duplicate rules",
                fields_json=fields,
                overall_confidence=90,
                error_code=None,
                started_at=now,
                completed_at=now,
                created_at=now,
            )
        )
        await session.flush()
    return evidence


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


async def test_same_sha_is_tenant_local_idempotent_audited_and_readable(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "same-sha")
    other_env = await _create_environment(business_session, "other-tenant")
    payment_a = await _create_payment(business_session, env)
    payment_b = await _create_payment(business_session, env)
    other_payment = await _create_payment(business_session, other_env)
    shared_sha = "a" * 64
    evidence_a = await _add_evidence(business_session, payment_a, sha256=shared_sha)
    await _add_evidence(business_session, payment_b, sha256=shared_sha)
    await _add_evidence(business_session, other_payment, sha256=shared_sha)

    detector = BasicDuplicateDetector(business_session)
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence_a.id,
    )
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence_a.id,
    )

    candidates = list(
        await business_session.scalars(
            select(PaymentDuplicateCandidateRecord).where(
                PaymentDuplicateCandidateRecord.business_id == env.business.id
            )
        )
    )
    assert len(candidates) == 1
    assert candidates[0].payment_a_id < candidates[0].payment_b_id
    assert candidates[0].signals_json == ["IDENTICAL_EVIDENCE_SHA"]
    assert payment_a.duplicate_status == "POSSIBLE_DUPLICATE"
    assert payment_b.duplicate_status == "POSSIBLE_DUPLICATE"
    assert other_payment.duplicate_status == "NONE"
    assert payment_a.verification_status == payment_b.verification_status == "RECORDED"

    audit_rows = list(
        await business_session.scalars(
            select(AuditEventRecord).where(
                AuditEventRecord.business_id == env.business.id,
                AuditEventRecord.action == "PAYMENT_POSSIBLE_DUPLICATE_DETECTED",
            )
        )
    )
    assert len(audit_rows) == 2
    assert all(row.actor_type == "SYSTEM" and row.actor_user_id is None for row in audit_rows)
    outbox_count = await business_session.scalar(
        select(func.count())
        .select_from(OutboxEventRecord)
        .where(
            OutboxEventRecord.business_id == env.business.id,
            OutboxEventRecord.event_type == "payment.possible_duplicate_detected",
        )
    )
    assert outbox_count == 2

    app = _app_using_session(business_session)
    headers = {
        "X-Business-Id": str(env.business.id),
        "X-Development-User-Id": str(env.user.id),
    }
    cross_headers = {
        "X-Business-Id": str(other_env.business.id),
        "X-Development-User-Id": str(other_env.user.id),
    }
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        payment_response = await client.get(f"/api/v1/payments/{payment_a.id}", headers=headers)
        assert payment_response.status_code == 200
        assert payment_response.json()["duplicate_status"] == "POSSIBLE_DUPLICATE"
        response = await client.get(
            f"/api/v1/payments/{payment_a.id}/duplicate-candidates", headers=headers
        )
        assert response.status_code == 200
        assert response.json()[0]["related_payment_id"] == str(payment_b.id)
        assert response.json()[0]["signals"] == ["IDENTICAL_EVIDENCE_SHA"]
        cross_response = await client.get(
            f"/api/v1/payments/{payment_a.id}/duplicate-candidates", headers=cross_headers
        )
        assert cross_response.status_code == 404


@pytest.mark.parametrize(
    ("left_fields", "right_fields", "should_match"),
    [
        (_fields(), _fields(operation_code=" op-123 "), True),
        (_fields(), _fields(method="PLIN"), False),
        (_fields(operation_code=None), _fields(operation_code=None, recipient=None), False),
        (
            _fields(operation_code=None),
            _fields(
                operation_code=None,
                occurred_at=datetime(2026, 9, 10, 20, 1, 30, tzinfo=UTC),
            ),
            True,
        ),
        (
            _fields(operation_code=None),
            _fields(
                operation_code=None,
                occurred_at=datetime(2026, 9, 10, 20, 1, 31, tzinfo=UTC),
            ),
            False,
        ),
        (_fields(operation_code=None), _fields(operation_code=None, recipient="Other"), False),
        (_fields(amount="50.00"), _fields(amount="50.01"), False),
    ],
)
async def test_field_rules_use_only_full_conservative_matches(
    business_session: AsyncSession,
    left_fields: dict[str, object],
    right_fields: dict[str, object],
    should_match: bool,
) -> None:
    env = await _create_environment(business_session, "rules")
    payment_a = await _create_payment(business_session, env)
    payment_b = await _create_payment(business_session, env)
    await _add_evidence(business_session, payment_a, sha256="1" * 64, fields=left_fields)
    evidence_b = await _add_evidence(
        business_session, payment_b, sha256="2" * 64, fields=right_fields
    )

    await BasicDuplicateDetector(business_session).reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_b.id,
        trigger_type="extraction.completed",
        trigger_id=evidence_b.id,
    )

    candidate_count = await business_session.scalar(
        select(func.count())
        .select_from(PaymentDuplicateCandidateRecord)
        .where(PaymentDuplicateCandidateRecord.business_id == env.business.id)
    )
    assert candidate_count == int(should_match)


async def test_latest_human_fields_supersede_and_can_reactivate_candidate(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "review")
    payment_a = await _create_payment(business_session, env)
    payment_b = await _create_payment(business_session, env)
    evidence_a = await _add_evidence(business_session, payment_a, sha256="3" * 64, fields=_fields())
    evidence_b = await _add_evidence(business_session, payment_b, sha256="4" * 64, fields=_fields())
    extraction_a = await business_session.scalar(
        select(PaymentEvidenceExtractionRecord).where(
            PaymentEvidenceExtractionRecord.evidence_id == evidence_a.id
        )
    )
    extraction_b = await business_session.scalar(
        select(PaymentEvidenceExtractionRecord).where(
            PaymentEvidenceExtractionRecord.evidence_id == evidence_b.id
        )
    )
    assert extraction_a is not None and extraction_b is not None
    detector = BasicDuplicateDetector(business_session)
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="extraction.completed",
        trigger_id=extraction_a.id,
    )
    candidate = await business_session.scalar(select(PaymentDuplicateCandidateRecord))
    assert candidate is not None and candidate.status == "ACTIVE"

    changed = _fields(operation_code="OP-999")
    review_a = PaymentEvidenceReviewRecord(
        business_id=env.business.id,
        evidence_id=evidence_a.id,
        extraction_id=extraction_a.id,
        revision=1,
        reviewed_by_user_id=env.user.id,
        corrections_json={"operation_code": "OP-999"},
        effective_fields_json=changed,
        reason="correct operation code",
        created_at=datetime.now(UTC),
    )
    business_session.add(review_a)
    evidence_a.status = "REVIEWED"
    await business_session.flush()
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="evidence.reviewed",
        trigger_id=review_a.id,
    )
    assert candidate.status == "SUPERSEDED"
    assert payment_a.duplicate_status == payment_b.duplicate_status == "NONE"

    review_b = PaymentEvidenceReviewRecord(
        business_id=env.business.id,
        evidence_id=evidence_b.id,
        extraction_id=extraction_b.id,
        revision=1,
        reviewed_by_user_id=env.user.id,
        corrections_json={"operation_code": "OP-999"},
        effective_fields_json=changed,
        reason="correct operation code",
        created_at=datetime.now(UTC),
    )
    business_session.add(review_b)
    evidence_b.status = "REVIEWED"
    await business_session.flush()
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_b.id,
        trigger_type="evidence.reviewed",
        trigger_id=review_b.id,
    )
    assert candidate.status == "ACTIVE"
    assert payment_a.duplicate_status == payment_b.duplicate_status == "POSSIBLE_DUPLICATE"


async def test_manual_terminal_duplicate_status_is_never_overwritten(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "manual")
    payment_a = await _create_payment(
        business_session, env, duplicate_status="RESOLVED_NOT_DUPLICATE"
    )
    payment_b = await _create_payment(business_session, env, duplicate_status="CONFIRMED_DUPLICATE")
    await _add_evidence(business_session, payment_a, sha256="5" * 64)
    evidence_b = await _add_evidence(business_session, payment_b, sha256="5" * 64)

    await BasicDuplicateDetector(business_session).reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_b.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence_b.id,
    )

    assert payment_a.duplicate_status == "RESOLVED_NOT_DUPLICATE"
    assert payment_b.duplicate_status == "CONFIRMED_DUPLICATE"
    assert payment_a.verification_status == payment_b.verification_status == "RECORDED"


async def test_integrity_failure_supersedes_sha_only_candidate(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "integrity")
    payment_a = await _create_payment(business_session, env)
    payment_b = await _create_payment(business_session, env)
    evidence_a = await _add_evidence(business_session, payment_a, sha256="9" * 64)
    await _add_evidence(business_session, payment_b, sha256="9" * 64)
    detector = BasicDuplicateDetector(business_session)
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence_a.id,
    )
    candidate = await business_session.scalar(select(PaymentDuplicateCandidateRecord))
    assert candidate is not None and candidate.status == "ACTIVE"

    now = datetime.now(UTC)
    extraction = PaymentEvidenceExtractionRecord(
        business_id=env.business.id,
        evidence_id=evidence_a.id,
        engine="test",
        engine_version="1",
        status="FAILED",
        attempts=1,
        raw_text=None,
        fields_json={},
        overall_confidence=0,
        error_code="STORAGE_HASH_MISMATCH",
        started_at=now,
        completed_at=now,
        created_at=now,
    )
    business_session.add(extraction)
    evidence_a.status = "FAILED"
    await business_session.flush()
    await detector.reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="extraction.completed",
        trigger_id=extraction.id,
    )

    assert candidate.status == "SUPERSEDED"
    assert payment_a.duplicate_status == payment_b.duplicate_status == "NONE"


async def test_multiple_evidence_on_one_payment_never_creates_self_candidate(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "multiple")
    payment = await _create_payment(business_session, env)
    evidence = await _add_evidence(business_session, payment, sha256="6" * 64)
    await _add_evidence(business_session, payment, sha256="6" * 64)

    await BasicDuplicateDetector(business_session).reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence.id,
    )

    count = await business_session.scalar(
        select(func.count()).select_from(PaymentDuplicateCandidateRecord)
    )
    assert count == 0


async def test_rollback_leaves_no_partial_candidate_status_audit_or_outbox(
    business_session: AsyncSession,
) -> None:
    env = await _create_environment(business_session, "rollback")
    payment_a = await _create_payment(business_session, env)
    payment_b = await _create_payment(business_session, env)
    evidence_a = await _add_evidence(business_session, payment_a, sha256="8" * 64)
    await _add_evidence(business_session, payment_b, sha256="8" * 64)
    payment_ids = (payment_a.id, payment_b.id)

    savepoint = await business_session.begin_nested()
    await BasicDuplicateDetector(business_session).reevaluate_payment(
        business_id=env.business.id,
        payment_id=payment_a.id,
        trigger_type="evidence.finalized",
        trigger_id=evidence_a.id,
    )
    await business_session.flush()
    await savepoint.rollback()

    candidate_count = await business_session.scalar(
        select(func.count())
        .select_from(PaymentDuplicateCandidateRecord)
        .where(PaymentDuplicateCandidateRecord.business_id == env.business.id)
    )
    statuses = set(
        await business_session.scalars(
            select(PaymentRecord.duplicate_status).where(PaymentRecord.id.in_(payment_ids))
        )
    )
    audit_count = await business_session.scalar(
        select(func.count())
        .select_from(AuditEventRecord)
        .where(
            AuditEventRecord.business_id == env.business.id,
            AuditEventRecord.action == "PAYMENT_POSSIBLE_DUPLICATE_DETECTED",
        )
    )
    outbox_count = await business_session.scalar(
        select(func.count())
        .select_from(OutboxEventRecord)
        .where(
            OutboxEventRecord.business_id == env.business.id,
            OutboxEventRecord.event_type == "payment.possible_duplicate_detected",
        )
    )
    assert candidate_count == audit_count == outbox_count == 0
    assert statuses == {"NONE"}


async def test_two_concurrent_detectors_create_one_pair(database: Database) -> None:
    async with database.transaction() as seed_session:
        env = await _create_environment(seed_session, "concurrent")
        payment_a = await _create_payment(seed_session, env)
        payment_b = await _create_payment(seed_session, env)
        evidence_a = await _add_evidence(seed_session, payment_a, sha256="7" * 64)
        evidence_b = await _add_evidence(seed_session, payment_b, sha256="7" * 64)
        business_id = env.business.id
        payment_a_id = payment_a.id
        payment_b_id = payment_b.id

    async def detect(payment_id: UUID, evidence_id: UUID) -> None:
        async with database.transaction() as session:
            await BasicDuplicateDetector(session).reevaluate_payment(
                business_id=business_id,
                payment_id=payment_id,
                trigger_type="evidence.finalized",
                trigger_id=evidence_id,
            )

    await asyncio.gather(
        detect(payment_a_id, evidence_a.id),
        detect(payment_b_id, evidence_b.id),
    )

    async with database.transaction() as verification_session:
        candidates = list(
            await verification_session.scalars(
                select(PaymentDuplicateCandidateRecord).where(
                    PaymentDuplicateCandidateRecord.business_id == business_id
                )
            )
        )
        assert len(candidates) == 1
        audit_count = await verification_session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == business_id,
                AuditEventRecord.action == "PAYMENT_POSSIBLE_DUPLICATE_DETECTED",
            )
        )
        assert audit_count == 2

        await verification_session.execute(
            delete(OutboxEventRecord).where(OutboxEventRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(AuditEventRecord).where(AuditEventRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(PaymentDuplicateCandidateRecord).where(
                PaymentDuplicateCandidateRecord.business_id == business_id
            )
        )
        await verification_session.execute(
            delete(PaymentAllocationRecord).where(
                PaymentAllocationRecord.business_id == business_id
            )
        )
        await verification_session.execute(
            delete(PaymentEvidenceExtractionRecord).where(
                PaymentEvidenceExtractionRecord.business_id == business_id
            )
        )
        await verification_session.execute(
            delete(PaymentEvidenceRecord).where(PaymentEvidenceRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(PaymentRecord).where(PaymentRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(SaleRecord).where(SaleRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(ShiftRecord).where(ShiftRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(RegisterRecord).where(RegisterRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(BranchRecord).where(BranchRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(MembershipRecord).where(MembershipRecord.business_id == business_id)
        )
        await verification_session.execute(
            delete(BusinessRecord).where(BusinessRecord.id == business_id)
        )
        await verification_session.execute(delete(UserRecord).where(UserRecord.id == env.user.id))
