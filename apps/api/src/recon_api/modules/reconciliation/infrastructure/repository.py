"""PostgreSQL snapshot reads and append-only reconciliation persistence."""

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import String, and_, case, cast, func, literal, or_, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.closing.infrastructure.models import CashCloseRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import (
    PaymentAllocationRecord,
    PaymentEvidenceRecord,
    PaymentRecord,
)
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.reconciliation.domain.entities import (
    AllocationFact,
    AnomalyDraft,
    DuplicateCandidateFact,
    EvidenceMethodFact,
    PaymentFact,
    ReconciliationAnomaly,
    ReconciliationRun,
    ReconciliationSourceSnapshot,
    SaleFact,
)
from recon_api.modules.reconciliation.domain.enums import (
    EvidenceMethodSource,
    ReconciliationAnomalyStatus,
    ReconciliationRunStatus,
)
from recon_api.modules.reconciliation.domain.errors import (
    ReconciliationAnomalyNotFoundError,
)
from recon_api.modules.reconciliation.infrastructure.models import (
    ReconciliationAnomalyRecord,
    ReconciliationAnomalyResolutionRecord,
    ReconciliationRunRecord,
)
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.domain.errors import ShiftNotFoundError
from recon_api.modules.shifts.infrastructure.models import ShiftRecord


def _json_array(rows: Any) -> Any:
    return (
        select(
            func.coalesce(
                func.jsonb_agg(rows.c.payload),
                cast(literal("[]"), JSONB),
            )
        )
        .select_from(rows)
        .scalar_subquery()
    )


def _money(value: object) -> Decimal:
    if not isinstance(value, str):
        raise TypeError("snapshot money must be encoded as an exact decimal string")
    return Decimal(value)


class SqlAlchemyReconciliationRepository:
    """Capture one statement-level source snapshot and persist its durable result."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def load_source_snapshot(
        self, *, business_id: UUID, shift_id: UUID
    ) -> ReconciliationSourceSnapshot:
        """Read every detector input in one PostgreSQL statement snapshot and lock the Shift."""
        sale_ids = select(SaleRecord.id).where(
            SaleRecord.business_id == business_id,
            SaleRecord.shift_id == shift_id,
        )
        payment_ids = select(PaymentRecord.id).where(
            PaymentRecord.business_id == business_id,
            PaymentRecord.shift_id == shift_id,
        )

        sales = (
            select(
                func.jsonb_build_object(
                    "id",
                    cast(SaleRecord.id, String),
                    "total_amount",
                    cast(SaleRecord.total_amount, String),
                    "currency",
                    SaleRecord.currency,
                    "status",
                    SaleRecord.status,
                ).label("payload")
            )
            .where(
                SaleRecord.business_id == business_id,
                SaleRecord.shift_id == shift_id,
            )
            .subquery()
        )
        payments = (
            select(
                func.jsonb_build_object(
                    "id",
                    cast(PaymentRecord.id, String),
                    "method",
                    PaymentRecord.method,
                    "amount",
                    cast(PaymentRecord.amount, String),
                    "currency",
                    PaymentRecord.currency,
                    "verification_status",
                    PaymentRecord.verification_status,
                    "duplicate_status",
                    PaymentRecord.duplicate_status,
                ).label("payload")
            )
            .where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.shift_id == shift_id,
            )
            .subquery()
        )
        allocations = (
            select(
                func.jsonb_build_object(
                    "payment_id",
                    cast(PaymentAllocationRecord.payment_id, String),
                    "sale_id",
                    cast(PaymentAllocationRecord.sale_id, String),
                    "allocated_amount",
                    cast(PaymentAllocationRecord.allocated_amount, String),
                    "currency",
                    PaymentAllocationRecord.currency,
                ).label("payload")
            )
            .where(
                PaymentAllocationRecord.business_id == business_id,
                or_(
                    PaymentAllocationRecord.sale_id.in_(sale_ids),
                    PaymentAllocationRecord.payment_id.in_(payment_ids),
                ),
            )
            .subquery()
        )
        candidates = (
            select(
                func.jsonb_build_object(
                    "id",
                    cast(PaymentDuplicateCandidateRecord.id, String),
                    "payment_a_id",
                    cast(PaymentDuplicateCandidateRecord.payment_a_id, String),
                    "payment_b_id",
                    cast(PaymentDuplicateCandidateRecord.payment_b_id, String),
                    "signals",
                    PaymentDuplicateCandidateRecord.signals_json,
                    "status",
                    PaymentDuplicateCandidateRecord.status,
                ).label("payload")
            )
            .where(
                PaymentDuplicateCandidateRecord.business_id == business_id,
                or_(
                    PaymentDuplicateCandidateRecord.payment_a_id.in_(payment_ids),
                    PaymentDuplicateCandidateRecord.payment_b_id.in_(payment_ids),
                ),
            )
            .subquery()
        )
        methods = self._authoritative_methods(
            business_id=business_id,
            shift_id=shift_id,
        )
        row = (
            await self._session.execute(
                select(
                    ShiftRecord.id,
                    _json_array(sales).label("sales"),
                    _json_array(payments).label("payments"),
                    _json_array(allocations).label("allocations"),
                    _json_array(candidates).label("candidates"),
                    _json_array(methods).label("methods"),
                    select(CashCloseRecord.difference_amount)
                    .where(
                        CashCloseRecord.business_id == business_id,
                        CashCloseRecord.shift_id == shift_id,
                    )
                    .scalar_subquery()
                    .label("cash_close_difference"),
                )
                .where(
                    ShiftRecord.business_id == business_id,
                    ShiftRecord.id == shift_id,
                )
                .with_for_update()
            )
        ).one_or_none()
        if row is None:
            raise ShiftNotFoundError(shift_id)
        return ReconciliationSourceSnapshot(
            shift_id=row.id,
            sales=tuple(
                SaleFact(
                    id=UUID(item["id"]),
                    total_amount=_money(item["total_amount"]),
                    currency=item["currency"],
                    status=item["status"],
                )
                for item in row.sales
            ),
            payments=tuple(
                PaymentFact(
                    id=UUID(item["id"]),
                    method=item["method"],
                    amount=_money(item["amount"]),
                    currency=item["currency"],
                    verification_status=item["verification_status"],
                    duplicate_status=item["duplicate_status"],
                )
                for item in row.payments
            ),
            allocations=tuple(
                AllocationFact(
                    payment_id=UUID(item["payment_id"]),
                    sale_id=UUID(item["sale_id"]),
                    allocated_amount=_money(item["allocated_amount"]),
                    currency=item["currency"],
                )
                for item in row.allocations
            ),
            duplicate_candidates=tuple(
                DuplicateCandidateFact(
                    id=UUID(item["id"]),
                    payment_a_id=UUID(item["payment_a_id"]),
                    payment_b_id=UUID(item["payment_b_id"]),
                    signals=tuple(item["signals"]),
                    status=item["status"],
                )
                for item in row.candidates
            ),
            evidence_methods=tuple(
                EvidenceMethodFact(
                    payment_id=UUID(item["payment_id"]),
                    evidence_id=UUID(item["evidence_id"]),
                    method=item["method"],
                    source=EvidenceMethodSource(item["source"]),
                )
                for item in row.methods
            ),
            cash_close_difference=row.cash_close_difference,
        )

    @staticmethod
    def _authoritative_methods(*, business_id: UUID, shift_id: UUID) -> Any:
        review_ranked = (
            select(
                PaymentEvidenceReviewRecord.evidence_id.label("evidence_id"),
                PaymentEvidenceReviewRecord.effective_fields_json.label("fields"),
                PaymentEvidenceReviewRecord.created_at.label("reviewed_at"),
                func.row_number()
                .over(
                    partition_by=PaymentEvidenceReviewRecord.evidence_id,
                    order_by=PaymentEvidenceReviewRecord.revision.desc(),
                )
                .label("revision_rank"),
            )
            .where(PaymentEvidenceReviewRecord.business_id == business_id)
            .subquery()
        )
        latest_review = (
            select(
                review_ranked.c.evidence_id,
                review_ranked.c.fields,
                review_ranked.c.reviewed_at,
            )
            .where(review_ranked.c.revision_rank == 1)
            .subquery()
        )
        effective_fields = cast(
            func.coalesce(
                latest_review.c.fields,
                PaymentEvidenceExtractionRecord.fields_json,
            ),
            JSONB,
        )
        reviewed = latest_review.c.evidence_id.is_not(None)
        source_timestamp = func.coalesce(
            latest_review.c.reviewed_at,
            PaymentEvidenceExtractionRecord.completed_at,
            PaymentEvidenceExtractionRecord.created_at,
            PaymentEvidenceRecord.created_at,
        )
        ranked = (
            select(
                PaymentEvidenceRecord.payment_id.label("payment_id"),
                PaymentEvidenceRecord.id.label("evidence_id"),
                effective_fields["payment_method"]["value"].as_string().label("method"),
                case((reviewed, "HUMAN_REVIEW"), else_="OCR").label("source"),
                func.row_number()
                .over(
                    partition_by=PaymentEvidenceRecord.payment_id,
                    order_by=(
                        case((reviewed, 0), else_=1),
                        source_timestamp.desc(),
                        PaymentEvidenceRecord.id.desc(),
                    ),
                )
                .label("method_rank"),
            )
            .join(
                PaymentRecord,
                and_(
                    PaymentRecord.business_id == PaymentEvidenceRecord.business_id,
                    PaymentRecord.id == PaymentEvidenceRecord.payment_id,
                ),
            )
            .outerjoin(
                PaymentEvidenceExtractionRecord,
                and_(
                    PaymentEvidenceExtractionRecord.business_id
                    == PaymentEvidenceRecord.business_id,
                    PaymentEvidenceExtractionRecord.evidence_id == PaymentEvidenceRecord.id,
                ),
            )
            .outerjoin(latest_review, latest_review.c.evidence_id == PaymentEvidenceRecord.id)
            .where(
                PaymentEvidenceRecord.business_id == business_id,
                PaymentRecord.shift_id == shift_id,
                or_(
                    reviewed,
                    PaymentEvidenceExtractionRecord.status == "EXTRACTED",
                ),
            )
            .subquery()
        )
        return (
            select(
                func.jsonb_build_object(
                    "payment_id",
                    cast(ranked.c.payment_id, String),
                    "evidence_id",
                    cast(ranked.c.evidence_id, String),
                    "method",
                    ranked.c.method,
                    "source",
                    ranked.c.source,
                ).label("payload")
            )
            .where(ranked.c.method_rank == 1)
            .subquery()
        )

    async def create_run(self, run: ReconciliationRun) -> ReconciliationRunRecord:
        record = ReconciliationRunRecord(
            id=run.id,
            business_id=run.business_id,
            shift_id=run.shift_id,
            status=run.status.value,
            started_at=run.started_at,
            completed_at=run.completed_at,
            created_by_user_id=run.created_by_user_id,
            request_id=run.request_id,
            cash_close_difference=run.cash_close_difference,
            created_at=run.created_at,
        )
        self._session.add(record)
        await self._session.flush()
        return record

    async def add_anomalies(
        self,
        *,
        run: ReconciliationRunRecord,
        drafts: tuple[AnomalyDraft, ...],
        created_at: datetime,
    ) -> tuple[ReconciliationAnomaly, ...]:
        records: list[ReconciliationAnomalyRecord] = []
        for index, draft in enumerate(drafts):
            identity = ":".join(
                (
                    str(index),
                    draft.type.value,
                    str(draft.sale_id or ""),
                    str(draft.payment_id or ""),
                    str(draft.related_payment_id or ""),
                )
            )
            records.append(
                ReconciliationAnomalyRecord(
                    id=uuid5(run.id, identity),
                    business_id=run.business_id,
                    reconciliation_run_id=run.id,
                    shift_id=run.shift_id,
                    type=draft.type.value,
                    status=ReconciliationAnomalyStatus.OPEN.value,
                    sale_id=draft.sale_id,
                    payment_id=draft.payment_id,
                    related_payment_id=draft.related_payment_id,
                    expected_amount=draft.expected_amount,
                    observed_amount=draft.observed_amount,
                    currency=draft.currency,
                    details_json=draft.details or {"reason_code": "UNSPECIFIED"},
                    created_at=created_at,
                )
            )
        self._session.add_all(records)
        await self._session.flush()
        return tuple(record.to_entity() for record in records)

    async def complete_run(
        self, run: ReconciliationRunRecord, *, completed_at: datetime
    ) -> ReconciliationRun:
        run.status = ReconciliationRunStatus.COMPLETED.value
        run.completed_at = completed_at
        await self._session.flush()
        return run.to_entity()

    async def get_latest_completed(
        self, *, business_id: UUID, shift_id: UUID
    ) -> ReconciliationRun | None:
        await self._require_shift(business_id=business_id, shift_id=shift_id)
        record = await self._session.scalar(
            select(ReconciliationRunRecord)
            .where(
                ReconciliationRunRecord.business_id == business_id,
                ReconciliationRunRecord.shift_id == shift_id,
                ReconciliationRunRecord.status == ReconciliationRunStatus.COMPLETED.value,
            )
            .order_by(
                ReconciliationRunRecord.completed_at.desc(),
                ReconciliationRunRecord.id.desc(),
            )
            .limit(1)
        )
        return record.to_entity() if record is not None else None

    async def list_anomalies(
        self, *, business_id: UUID, run_id: UUID
    ) -> tuple[ReconciliationAnomaly, ...]:
        rows = (
            await self._session.execute(
                select(
                    ReconciliationAnomalyRecord,
                    ReconciliationAnomalyResolutionRecord,
                )
                .outerjoin(
                    ReconciliationAnomalyResolutionRecord,
                    and_(
                        ReconciliationAnomalyResolutionRecord.business_id == business_id,
                        ReconciliationAnomalyResolutionRecord.anomaly_id
                        == ReconciliationAnomalyRecord.id,
                    ),
                )
                .where(
                    ReconciliationAnomalyRecord.business_id == business_id,
                    ReconciliationAnomalyRecord.reconciliation_run_id == run_id,
                )
                .order_by(
                    ReconciliationAnomalyRecord.type,
                    ReconciliationAnomalyRecord.sale_id,
                    ReconciliationAnomalyRecord.payment_id,
                    ReconciliationAnomalyRecord.related_payment_id,
                    ReconciliationAnomalyRecord.id,
                )
            )
        ).all()
        return tuple(
            anomaly_rec.to_entity(
                resolution=resolution_rec.to_entity() if resolution_rec is not None else None
            )
            for anomaly_rec, resolution_rec in rows
        )

    async def get_anomaly_for_resolution(
        self,
        *,
        business_id: UUID,
        shift_id: UUID,
        anomaly_id: UUID,
    ) -> tuple[ReconciliationAnomalyRecord, ReconciliationAnomalyResolutionRecord | None]:
        await self._require_shift(business_id=business_id, shift_id=shift_id)
        row = (
            await self._session.execute(
                select(
                    ReconciliationAnomalyRecord,
                    ReconciliationAnomalyResolutionRecord,
                )
                .outerjoin(
                    ReconciliationAnomalyResolutionRecord,
                    and_(
                        ReconciliationAnomalyResolutionRecord.business_id == business_id,
                        ReconciliationAnomalyResolutionRecord.anomaly_id
                        == ReconciliationAnomalyRecord.id,
                    ),
                )
                .where(
                    ReconciliationAnomalyRecord.business_id == business_id,
                    ReconciliationAnomalyRecord.shift_id == shift_id,
                    ReconciliationAnomalyRecord.id == anomaly_id,
                )
                .with_for_update(of=ReconciliationAnomalyRecord)
            )
        ).one_or_none()
        if row is None:
            raise ReconciliationAnomalyNotFoundError(anomaly_id)
        return row[0], row[1]

    async def create_resolution(
        self,
        *,
        resolution_id: UUID,
        business_id: UUID,
        shift_id: UUID,
        reconciliation_run_id: UUID,
        anomaly_id: UUID,
        resolved_by_user_id: UUID,
        reason: str,
        resolved_at: datetime,
    ) -> ReconciliationAnomalyResolutionRecord:
        record = ReconciliationAnomalyResolutionRecord(
            id=resolution_id,
            business_id=business_id,
            shift_id=shift_id,
            reconciliation_run_id=reconciliation_run_id,
            anomaly_id=anomaly_id,
            resolved_by_user_id=resolved_by_user_id,
            reason=reason,
            resolved_at=resolved_at,
            created_at=resolved_at,
        )
        self._session.add(record)
        await self._session.flush()
        return record

    async def _require_shift(self, *, business_id: UUID, shift_id: UUID) -> None:
        shift_exists = await self._session.scalar(
            select(ShiftRecord.id).where(
                ShiftRecord.business_id == business_id,
                ShiftRecord.id == shift_id,
            )
        )
        if shift_exists is None:
            raise ShiftNotFoundError(shift_id)
