"""Transactional rollback and concurrency guarantees for FIN-001."""

import asyncio
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select

from recon_api.core.database.boundary import Database
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.cash_movements.application.use_cases import CreateCashMovement
from recon_api.modules.cash_movements.domain.enums import CashMovementType
from recon_api.modules.cash_movements.infrastructure.models import CashMovementRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.application.use_cases import RecordCashPayment
from recon_api.modules.payments.domain.entities import PaymentAllocation
from recon_api.modules.payments.domain.enums import PaymentMethod
from recon_api.modules.payments.infrastructure.models import PaymentAllocationRecord, PaymentRecord
from recon_api.modules.payments.infrastructure.repositories import SqlAlchemyPaymentRepository
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


async def _committed_environment(
    database: Database,
) -> tuple[Business, UUID, UUID, UUID, UUID]:
    async with database.transaction() as session:
        user = UserRecord()
        business_record = BusinessRecord(name=f"Concurrent {uuid4().hex}", currency="PEN")
        session.add_all([user, business_record])
        await session.flush()
        session.add(
            MembershipRecord(
                business_id=business_record.id,
                user_id=user.id,
                role=BusinessRole.OWNER,
            )
        )
        branch = BranchRecord(business_id=business_record.id, name="Branch")
        session.add(branch)
        await session.flush()
        register = RegisterRecord(
            business_id=business_record.id,
            branch_id=branch.id,
            name="Register",
            code=f"REG-{uuid4().hex[:10]}",
        )
        session.add(register)
        await session.flush()
        shift = ShiftRecord(
            business_id=business_record.id,
            register_id=register.id,
            opened_by_user_id=user.id,
            opening_cash=Decimal("100.00"),
            currency="PEN",
            status="OPEN",
        )
        session.add(shift)
        await session.flush()
        business = Business(
            id=business_record.id,
            name=business_record.name,
            currency=business_record.currency,
            timezone=business_record.timezone,
            operating_mode=BusinessOperatingMode.SOLO,
            created_at=business_record.created_at,
            updated_at=business_record.updated_at,
        )
        return business, user.id, branch.id, register.id, shift.id


async def test_concurrent_same_idempotency_key_creates_one_movement(
    database: Database,
) -> None:
    business, user_id, _, _, shift_id = await _committed_environment(database)

    async def issue_command() -> dict[str, object]:
        async with database.transaction() as session:
            return await CreateCashMovement(session).execute(
                business=business,
                role=BusinessRole.OWNER,
                actor_user_id=user_id,
                shift_id=shift_id,
                movement_type=CashMovementType.CASH_IN,
                amount=Decimal("10.00"),
                currency="PEN",
                reason="Concurrent drawer top-up",
                idempotency_key="concurrent-one-key",
                request_id="request-concurrent-one-key",
            )

    first, second = await asyncio.gather(issue_command(), issue_command())
    assert first == second

    async with database.transaction() as session:
        movement_count = await session.scalar(
            select(func.count())
            .select_from(CashMovementRecord)
            .where(
                CashMovementRecord.business_id == business.id,
                CashMovementRecord.shift_id == shift_id,
            )
        )
        key_count = await session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == business.id,
                IdempotencyKeyRecord.key == "concurrent-one-key",
            )
        )
        assert movement_count == 1
        assert key_count == 1


async def test_payment_allocation_failure_rolls_back_entire_command(
    database: Database,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    business, user_id, branch_id, register_id, shift_id = await _committed_environment(database)
    sale_id = uuid4()
    now = datetime.now(UTC)
    async with database.transaction() as session:
        session.add(
            SaleRecord(
                id=sale_id,
                business_id=business.id,
                branch_id=branch_id,
                register_id=register_id,
                shift_id=shift_id,
                created_by_user_id=user_id,
                sale_number=f"ROLLBACK-{sale_id.hex}",
                total_amount=Decimal("42.00"),
                currency="PEN",
                status="RECORDED",
                occurred_at=now,
                created_at=now,
            )
        )

    async def fail_after_payment_insert(
        self: SqlAlchemyPaymentRepository,
        *,
        business_id: UUID,
        allocation: PaymentAllocation,
    ) -> PaymentAllocation:
        del self, business_id, allocation
        raise RuntimeError("forced allocation failure")

    monkeypatch.setattr(
        SqlAlchemyPaymentRepository,
        "create_allocation",
        fail_after_payment_insert,
    )

    with pytest.raises(RuntimeError, match="forced allocation failure"):
        async with database.transaction() as session:
            await RecordCashPayment(session).execute(
                business_id=business.id,
                business_currency="PEN",
                actor_user_id=user_id,
                sale_id=sale_id,
                method=PaymentMethod.CASH,
                amount=Decimal("42.00"),
                currency="PEN",
                idempotency_key="payment-forced-rollback",
                request_id="request-payment-forced-rollback",
            )

    async with database.transaction() as session:
        payment_count = await session.scalar(
            select(func.count())
            .select_from(PaymentRecord)
            .where(PaymentRecord.business_id == business.id)
        )
        allocation_count = await session.scalar(
            select(func.count())
            .select_from(PaymentAllocationRecord)
            .where(PaymentAllocationRecord.business_id == business.id)
        )
        audit_count = await session.scalar(
            select(func.count())
            .select_from(AuditEventRecord)
            .where(
                AuditEventRecord.business_id == business.id,
                AuditEventRecord.action == "CASH_PAYMENT_RECORDED",
            )
        )
        outbox_count = await session.scalar(
            select(func.count())
            .select_from(OutboxEventRecord)
            .where(
                OutboxEventRecord.business_id == business.id,
                OutboxEventRecord.event_type == "CASH_PAYMENT_RECORDED",
            )
        )
        key_count = await session.scalar(
            select(func.count())
            .select_from(IdempotencyKeyRecord)
            .where(
                IdempotencyKeyRecord.business_id == business.id,
                IdempotencyKeyRecord.key == "payment-forced-rollback",
            )
        )
        assert payment_count == 0
        assert allocation_count == 0
        assert audit_count == 0
        assert outbox_count == 0
        assert key_count == 0
