"""Atomic Payment, allocation, and evidence command use cases."""

import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import (
    CurrencyMismatchError,
    ShiftNotOpenError,
)
from recon_api.modules.financial_controls.infrastructure.models import AuditEventRecord
from recon_api.modules.payments.application.duplicate_detection import BasicDuplicateDetector
from recon_api.modules.payments.application.ports import StoragePort
from recon_api.modules.payments.domain.entities import Payment, PaymentAllocation, PaymentEvidence
from recon_api.modules.payments.domain.enums import (
    AllowedEvidenceMimeType,
    CaptureSource,
    DuplicateStatus,
    EvidenceStatus,
    EvidenceType,
    PaymentMethod,
    PaymentSource,
    PaymentVerificationStatus,
)
from recon_api.modules.payments.domain.errors import (
    ClientCaptureConflictError,
    EvidenceAlreadyFinalizedError,
    EvidenceNotAllowedForCashError,
    EvidencePayloadTooLargeError,
    EvidenceVerificationFailedError,
    InvalidEvidenceMimeTypeError,
    InvalidPaymentAmountError,
    PaymentAmountMismatchError,
    PaymentNotFoundError,
    SaleAlreadyAllocatedError,
    StandaloneCashPaymentNotAllowedError,
)
from recon_api.modules.payments.infrastructure.repositories import SqlAlchemyPaymentRepository
from recon_api.modules.payments.infrastructure.storage import (
    derive_final_evidence_storage_key,
    generate_staging_storage_key,
    validate_storage_key,
)
from recon_api.modules.sales.domain.errors import SaleNotFoundError
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.domain.enums import ShiftStatus
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

MAX_EVIDENCE_SIZE_BYTES = 10 * 1024 * 1024


def payment_response(
    payment: Payment,
    allocation: PaymentAllocation | None,
) -> dict[str, Any]:
    """Build the canonical nested Payment response."""
    return {
        "id": str(payment.id),
        "business_id": str(payment.business_id),
        "shift_id": str(payment.shift_id) if payment.shift_id is not None else None,
        "created_by_user_id": str(payment.created_by_user_id),
        "method": payment.method.value,
        "amount": f"{payment.amount:.2f}",
        "currency": payment.currency,
        "verification_status": payment.verification_status.value,
        "duplicate_status": payment.duplicate_status.value,
        "source": payment.source.value,
        "client_capture_id": (
            str(payment.client_capture_id) if payment.client_capture_id is not None else None
        ),
        "external_sale_id": (
            str(payment.external_sale_id) if payment.external_sale_id is not None else None
        ),
        "occurred_at": payment.occurred_at.isoformat().replace("+00:00", "Z"),
        "created_at": payment.created_at.isoformat().replace("+00:00", "Z"),
        "allocation": (
            {
                "payment_id": str(allocation.payment_id),
                "sale_id": str(allocation.sale_id),
                "allocated_amount": f"{allocation.allocated_amount:.2f}",
                "currency": allocation.currency,
            }
            if allocation is not None
            else None
        ),
    }


def evidence_response(evidence: PaymentEvidence) -> dict[str, Any]:
    """Build the canonical PaymentEvidence response."""
    return {
        "id": str(evidence.id),
        "business_id": str(evidence.business_id),
        "payment_id": str(evidence.payment_id),
        "storage_key": evidence.storage_key,
        "sha256": evidence.sha256,
        "mime_type": evidence.mime_type,
        "size_bytes": evidence.size_bytes,
        "evidence_type": evidence.evidence_type.value,
        "capture_source": evidence.capture_source.value,
        "status": evidence.status.value,
        "captured_at": evidence.captured_at.isoformat().replace("+00:00", "Z"),
        "created_at": evidence.created_at.isoformat().replace("+00:00", "Z"),
    }


class RecordPayment:
    """Create one RECORDED Payment and one equal allocation atomically."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        sale_id: UUID,
        method: PaymentMethod,
        amount: Decimal,
        currency: str,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        is_cash = method == PaymentMethod.CASH
        command_name = "RECORD_CASH_PAYMENT" if is_cash else "RECORD_DIGITAL_PAYMENT"
        action_name = "CASH_PAYMENT_RECORDED" if is_cash else "DIGITAL_PAYMENT_RECORDED"

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name=command_name,
            target_id=str(sale_id),
            actor_user_id=actor_user_id,
            payload={
                "sale_id": str(sale_id),
                "method": method.value,
                "amount": f"{amount:.2f}",
                "currency": currency,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        sale = await self._session.scalar(
            select(SaleRecord).where(
                SaleRecord.business_id == business_id,
                SaleRecord.id == sale_id,
            )
        )
        if sale is None:
            raise SaleNotFoundError(sale_id)

        shift = await self._session.scalar(
            select(ShiftRecord)
            .where(
                ShiftRecord.business_id == business_id,
                ShiftRecord.id == sale.shift_id,
            )
            .with_for_update()
        )
        if shift is None:
            raise SaleNotFoundError(sale_id)
        if shift.status != ShiftStatus.OPEN.value:
            raise ShiftNotOpenError

        sale = await self._session.scalar(
            select(SaleRecord).where(
                SaleRecord.business_id == business_id,
                SaleRecord.id == sale_id,
            )
        )
        if sale is None or sale.shift_id != shift.id:
            raise SaleNotFoundError(sale_id)
        if currency != business_currency or currency != shift.currency or currency != sale.currency:
            raise CurrencyMismatchError
        if amount != sale.total_amount:
            raise PaymentAmountMismatchError

        repository = SqlAlchemyPaymentRepository(self._session)
        if await repository.sale_has_allocation(business_id, sale_id):
            raise SaleAlreadyAllocatedError
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        now = datetime.now(UTC)
        payment = await repository.create_payment(
            Payment(
                id=uuid4(),
                business_id=business_id,
                shift_id=shift.id,
                created_by_user_id=actor_user_id,
                method=method,
                amount=amount,
                currency=currency,
                verification_status=PaymentVerificationStatus.RECORDED,
                occurred_at=now,
                created_at=now,
                duplicate_status=DuplicateStatus.NONE,
                source=PaymentSource.QADRA_SALE,
                client_capture_id=None,
            )
        )
        allocation = await repository.create_allocation(
            business_id=business_id,
            allocation=PaymentAllocation(
                payment_id=payment.id,
                sale_id=sale_id,
                allocated_amount=amount,
                currency=currency,
            ),
        )
        body = payment_response(payment, allocation)
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="Payment",
            entity_id=payment.id,
            action=action_name,
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="Payment",
            result_entity_id=payment.id,
        )
        return body


RecordCashPayment = RecordPayment


class RecordQuickCapturePayment:
    """Record one shiftless, unallocated digital Payment declaration idempotently."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        client_capture_id: UUID,
        method: PaymentMethod,
        amount: Decimal,
        currency: str,
        occurred_at: datetime,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        if method == PaymentMethod.CASH:
            raise StandaloneCashPaymentNotAllowedError
        if currency != business_currency:
            raise CurrencyMismatchError
        if amount <= Decimal("0.00"):
            raise InvalidPaymentAmountError

        canonical_occurred_at = (
            occurred_at.astimezone(UTC)
            if occurred_at.tzinfo is not None
            else occurred_at.replace(tzinfo=UTC)
        )
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="RECORD_QUICK_CAPTURE_PAYMENT",
            target_id=str(client_capture_id),
            actor_user_id=actor_user_id,
            payload={
                "client_capture_id": str(client_capture_id),
                "method": method.value,
                "amount": f"{amount:.2f}",
                "currency": currency,
                "occurred_at": canonical_occurred_at.isoformat().replace("+00:00", "Z"),
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": f"quick-capture:{business_id}:{client_capture_id}"},
        )
        repository = SqlAlchemyPaymentRepository(self._session)
        existing = await repository.get_by_client_capture_id(business_id, client_capture_id)
        if existing is not None:
            existing_occurred_at = (
                existing.occurred_at.astimezone(UTC)
                if existing.occurred_at.tzinfo is not None
                else existing.occurred_at.replace(tzinfo=UTC)
            )
            if (
                existing.source != PaymentSource.QUICK_CAPTURE
                or existing.created_by_user_id != actor_user_id
                or existing.method != method
                or existing.amount != amount
                or existing.currency != currency
                or existing_occurred_at != canonical_occurred_at
            ):
                raise ClientCaptureConflictError
            body = payment_response(existing, None)
            await complete_command(
                self._session,
                record_id=decision.record_id,
                response_status=201,
                response_body=body,
                result_entity_type="Payment",
                result_entity_id=existing.id,
            )
            return body

        now = datetime.now(UTC)
        payment = await repository.create_payment(
            Payment(
                id=uuid4(),
                business_id=business_id,
                shift_id=None,
                created_by_user_id=actor_user_id,
                method=method,
                amount=amount,
                currency=currency,
                verification_status=PaymentVerificationStatus.RECORDED,
                occurred_at=canonical_occurred_at,
                created_at=now,
                duplicate_status=DuplicateStatus.NONE,
                source=PaymentSource.QUICK_CAPTURE,
                client_capture_id=client_capture_id,
            )
        )
        body = payment_response(payment, None)
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="Payment",
            entity_id=payment.id,
            action="DIGITAL_PAYMENT_QUICK_CAPTURE_RECORDED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="Payment",
            result_entity_id=payment.id,
        )
        return body


class CreateEvidenceUploadIntent:
    """Generate a presigned upload URL for attaching evidence to a digital payment."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        payment_id: UUID,
        mime_type: str,
        size_bytes: int,
        capture_source: CaptureSource,
        storage: StoragePort,
        ttl_seconds: int = 900,
    ) -> dict[str, Any]:
        allowed_mimes = {
            AllowedEvidenceMimeType.JPEG.value,
            AllowedEvidenceMimeType.PNG.value,
            AllowedEvidenceMimeType.WEBP.value,
        }
        if mime_type not in allowed_mimes:
            raise InvalidEvidenceMimeTypeError(mime_type)

        if size_bytes <= 0 or size_bytes > MAX_EVIDENCE_SIZE_BYTES:
            raise EvidencePayloadTooLargeError(size_bytes)

        repo = SqlAlchemyPaymentRepository(self._session)
        payment = await repo.get_payment_in_business(business_id, payment_id)
        if payment is None:
            raise PaymentNotFoundError(payment_id)

        if payment.method == PaymentMethod.CASH:
            raise EvidenceNotAllowedForCashError

        storage_key = generate_staging_storage_key(business_id, payment_id)
        now = datetime.now(UTC)
        expires_at = now + timedelta(seconds=ttl_seconds)

        upload_url, required_headers = storage.generate_presigned_upload_url(
            storage_key=storage_key,
            mime_type=mime_type,
            expires_in_seconds=ttl_seconds,
        )

        return {
            "storage_key": storage_key,
            "upload_url": upload_url,
            "upload_fields": {},
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
            "required_headers": required_headers,
        }


class FinalizePaymentEvidence:
    """Idempotently verify uploaded object and persist PaymentEvidence."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        payment_id: UUID,
        storage_key: str,
        sha256: str,
        mime_type: str,
        size_bytes: int,
        evidence_type: EvidenceType,
        capture_source: CaptureSource,
        captured_at: datetime,
        idempotency_key: str,
        request_id: str,
        storage: StoragePort,
    ) -> dict[str, Any]:
        validate_storage_key(
            storage_key,
            expected_business_id=business_id,
            expected_payment_id=payment_id,
            allowed_categories=("staging",),
        )

        allowed_mimes = {
            AllowedEvidenceMimeType.JPEG.value,
            AllowedEvidenceMimeType.PNG.value,
            AllowedEvidenceMimeType.WEBP.value,
        }
        if mime_type not in allowed_mimes:
            raise InvalidEvidenceMimeTypeError(mime_type)

        if size_bytes <= 0 or size_bytes > MAX_EVIDENCE_SIZE_BYTES:
            raise EvidencePayloadTooLargeError(size_bytes)

        sha256_clean = sha256.lower().strip()
        if len(sha256_clean) != 64 or not re.match(r"^[0-9a-f]{64}$", sha256_clean):
            raise EvidenceVerificationFailedError("Invalid SHA-256 format.")

        captured_at_canonical = (
            captured_at.astimezone(UTC).isoformat().replace("+00:00", "Z")
            if captured_at.tzinfo
            else captured_at.replace(tzinfo=UTC).isoformat().replace("+00:00", "Z")
        )

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="FINALIZE_PAYMENT_EVIDENCE",
            target_id=str(payment_id),
            actor_user_id=actor_user_id,
            payload={
                "payment_id": str(payment_id),
                "storage_key": storage_key,
                "sha256": sha256_clean,
                "mime_type": mime_type,
                "size_bytes": str(size_bytes),
                "evidence_type": evidence_type.value,
                "capture_source": capture_source.value,
                "captured_at": captured_at_canonical,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        repo = SqlAlchemyPaymentRepository(self._session)
        payment = await repo.get_payment_in_business(business_id, payment_id)
        if payment is None:
            raise PaymentNotFoundError(payment_id)

        if payment.method == PaymentMethod.CASH:
            raise EvidenceNotAllowedForCashError

        verified = await storage.verify_object_and_compute_sha256(
            storage_key=storage_key,
            expected_size_bytes=size_bytes,
            expected_mime_type=mime_type,
            expected_sha256=sha256_clean,
        )

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        final_storage_key = derive_final_evidence_storage_key(
            storage_key,
            expected_business_id=business_id,
            expected_payment_id=payment_id,
        )

        existing_evidence = await repo.get_evidence_by_storage_key(business_id, final_storage_key)
        if existing_evidence is not None:
            raise EvidenceAlreadyFinalizedError

        await storage.promote_staging_object(
            staging_key=storage_key,
            final_key=final_storage_key,
            source_etag=verified.etag,
        )

        now = datetime.now(UTC)
        try:
            async with self._session.begin_nested():
                evidence = await repo.create_evidence(
                    PaymentEvidence(
                        id=uuid4(),
                        business_id=business_id,
                        payment_id=payment.id,
                        storage_key=final_storage_key,
                        sha256=verified.sha256,
                        mime_type=verified.mime_type,
                        size_bytes=verified.size_bytes,
                        evidence_type=evidence_type,
                        capture_source=capture_source,
                        status=EvidenceStatus.UPLOADED,
                        captured_at=captured_at,
                        created_at=now,
                    )
                )
        except IntegrityError as err:
            raise EvidenceAlreadyFinalizedError from err

        body = evidence_response(evidence)

        self._session.add(
            AuditEventRecord(
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="PaymentEvidence",
                entity_id=evidence.id,
                action="PAYMENT_EVIDENCE_UPLOADED",
                occurred_at=now,
                request_id=request_id,
                before_json=None,
                after_json=body,
            )
        )
        await BasicDuplicateDetector(self._session).reevaluate_payment(
            business_id=business_id,
            payment_id=payment.id,
            trigger_type="evidence.finalized",
            trigger_id=evidence.id,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="PaymentEvidence",
            result_entity_id=evidence.id,
        )
        return body
