"""Transactional conservative duplicate detection and candidate reevaluation."""

from collections import defaultdict
from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    OutboxEventRecord,
)
from recon_api.modules.payments.domain.duplicates import (
    DuplicateCandidateStatus,
    DuplicateSignal,
    field_signals,
)
from recon_api.modules.payments.domain.enums import DuplicateStatus, PaymentMethod
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.duplicate_repository import (
    DuplicateEvidenceRepository,
    EvidenceSnapshot,
)
from recon_api.modules.payments.infrastructure.models import PaymentRecord

_DETECTOR_VERSION = "AUTOMATIC_BASIC_V1"
_SIGNAL_ORDER = {signal: index for index, signal in enumerate(DuplicateSignal)}


class BasicDuplicateDetector:
    """Converge candidates and Payment statuses inside the caller's transaction."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def reevaluate_payment(
        self,
        *,
        business_id: UUID,
        payment_id: UUID,
        trigger_type: str,
        trigger_id: UUID,
    ) -> None:
        """Reevaluate one Payment using hashes and effective evidence fields only."""
        await self._session.flush()
        repository = DuplicateEvidenceRepository(self._session)
        await repository.serialize_business(business_id)

        payment = await self._session.scalar(
            select(PaymentRecord).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        if payment is None or payment.method == PaymentMethod.CASH.value:
            return

        source_snapshots = await repository.load_snapshots(business_id, {payment_id})
        source = source_snapshots.get(payment_id, [])
        existing = await repository.existing_candidates(business_id, payment_id)
        candidate_payment_ids = set(existing)
        candidate_payment_ids.update(
            await repository.discover_candidate_payments(
                business_id=business_id,
                payment_id=payment_id,
                snapshots=source,
            )
        )
        candidate_payment_ids.discard(payment_id)

        peer_snapshots = await repository.load_snapshots(business_id, candidate_payment_ids)
        now = datetime.now(UTC)
        touched_payment_ids = {payment_id, *candidate_payment_ids}
        for other_payment_id in sorted(candidate_payment_ids, key=str):
            signals = self._signals(source, peer_snapshots.get(other_payment_id, []))
            candidate = existing.get(other_payment_id)
            if signals:
                serialized_signals = [signal.value for signal in signals]
                if candidate is None:
                    payment_a_id, payment_b_id = sorted((payment_id, other_payment_id), key=str)
                    candidate = PaymentDuplicateCandidateRecord(
                        id=uuid4(),
                        business_id=business_id,
                        payment_a_id=payment_a_id,
                        payment_b_id=payment_b_id,
                        detected_by=_DETECTOR_VERSION,
                        signals_json=serialized_signals,
                        status=DuplicateCandidateStatus.ACTIVE.value,
                        created_at=now,
                        updated_at=now,
                    )
                    self._session.add(candidate)
                    existing[other_payment_id] = candidate
                elif (
                    candidate.status != DuplicateCandidateStatus.ACTIVE.value
                    or candidate.signals_json != serialized_signals
                ):
                    candidate.status = DuplicateCandidateStatus.ACTIVE.value
                    candidate.signals_json = serialized_signals
                    candidate.updated_at = now
            elif (
                candidate is not None and candidate.status == DuplicateCandidateStatus.ACTIVE.value
            ):
                candidate.status = DuplicateCandidateStatus.SUPERSEDED.value
                candidate.updated_at = now

        await self._session.flush()
        await self._synchronize_payment_statuses(
            business_id=business_id,
            payment_ids=touched_payment_ids,
            trigger_type=trigger_type,
            trigger_id=trigger_id,
            occurred_at=now,
        )

    @staticmethod
    def _signals(
        source: list[EvidenceSnapshot],
        other: list[EvidenceSnapshot],
    ) -> tuple[DuplicateSignal, ...]:
        signals: set[DuplicateSignal] = set()
        source_hashes = {item.sha256 for item in source if item.sha256 is not None}
        other_hashes = {item.sha256 for item in other if item.sha256 is not None}
        if source_hashes & other_hashes:
            signals.add(DuplicateSignal.IDENTICAL_EVIDENCE_SHA)
        for left in source:
            if left.fields is None:
                continue
            for right in other:
                if right.fields is not None:
                    signals.update(field_signals(left.fields, right.fields))
        return tuple(sorted(signals, key=_SIGNAL_ORDER.__getitem__))

    async def _synchronize_payment_statuses(
        self,
        *,
        business_id: UUID,
        payment_ids: set[UUID],
        trigger_type: str,
        trigger_id: UUID,
        occurred_at: datetime,
    ) -> None:
        if not payment_ids:
            return
        payments = list(
            await self._session.scalars(
                select(PaymentRecord)
                .where(
                    PaymentRecord.business_id == business_id,
                    PaymentRecord.id.in_(payment_ids),
                )
                .order_by(PaymentRecord.id)
                .with_for_update()
            )
        )
        active_candidates = list(
            await self._session.scalars(
                select(PaymentDuplicateCandidateRecord).where(
                    PaymentDuplicateCandidateRecord.business_id == business_id,
                    PaymentDuplicateCandidateRecord.status == DuplicateCandidateStatus.ACTIVE.value,
                    or_(
                        PaymentDuplicateCandidateRecord.payment_a_id.in_(payment_ids),
                        PaymentDuplicateCandidateRecord.payment_b_id.in_(payment_ids),
                    ),
                )
            )
        )
        active_by_payment: defaultdict[UUID, list[PaymentDuplicateCandidateRecord]] = defaultdict(
            list
        )
        for candidate in active_candidates:
            active_by_payment[candidate.payment_a_id].append(candidate)
            active_by_payment[candidate.payment_b_id].append(candidate)

        request_id = f"duplicate:{trigger_type}:{trigger_id}"[:128]
        for payment in payments:
            active = sorted(active_by_payment[payment.id], key=lambda item: str(item.id))
            before_status = payment.duplicate_status
            if active and before_status == DuplicateStatus.NONE.value:
                payment.duplicate_status = DuplicateStatus.POSSIBLE_DUPLICATE.value
                candidate = active[0]
                related_payment_id = (
                    candidate.payment_b_id
                    if candidate.payment_a_id == payment.id
                    else candidate.payment_a_id
                )
                self._session.add_all(
                    [
                        AuditEventRecord(
                            business_id=business_id,
                            actor_user_id=None,
                            actor_type="SYSTEM",
                            entity_type="Payment",
                            entity_id=payment.id,
                            action="PAYMENT_POSSIBLE_DUPLICATE_DETECTED",
                            occurred_at=occurred_at,
                            request_id=request_id,
                            before_json={"duplicate_status": before_status},
                            after_json={
                                "duplicate_status": payment.duplicate_status,
                                "candidate_id": str(candidate.id),
                                "trigger_type": trigger_type,
                                "trigger_id": str(trigger_id),
                            },
                        ),
                        OutboxEventRecord(
                            business_id=business_id,
                            event_type="payment.possible_duplicate_detected",
                            aggregate_type="Payment",
                            aggregate_id=payment.id,
                            payload={
                                "business_id": str(business_id),
                                "payment_id": str(payment.id),
                                "candidate_id": str(candidate.id),
                                "related_payment_id": str(related_payment_id),
                            },
                            occurred_at=occurred_at,
                        ),
                    ]
                )
            elif not active and before_status == DuplicateStatus.POSSIBLE_DUPLICATE.value:
                payment.duplicate_status = DuplicateStatus.NONE.value
                self._session.add(
                    AuditEventRecord(
                        business_id=business_id,
                        actor_user_id=None,
                        actor_type="SYSTEM",
                        entity_type="Payment",
                        entity_id=payment.id,
                        action="PAYMENT_POSSIBLE_DUPLICATE_CLEARED",
                        occurred_at=occurred_at,
                        request_id=request_id,
                        before_json={"duplicate_status": before_status},
                        after_json={
                            "duplicate_status": payment.duplicate_status,
                            "trigger_type": trigger_type,
                            "trigger_id": str(trigger_id),
                        },
                    )
                )
