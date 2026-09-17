"""Durable reconciliation run and anomaly snapshot records."""

from datetime import datetime
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID
from sqlalchemy.orm import Mapped, mapped_column

from recon_api.core.database.base import Base
from recon_api.modules.businesses.infrastructure.models import (  # noqa: F401
    BusinessRecord,
    MembershipRecord,
)
from recon_api.modules.closing.infrastructure.models import CashCloseRecord  # noqa: F401
from recon_api.modules.payments.infrastructure.models import PaymentRecord  # noqa: F401
from recon_api.modules.reconciliation.domain.entities import (
    AnomalyDetailValue,
    ReconciliationAnomaly,
    ReconciliationAnomalyResolution,
    ReconciliationRun,
)
from recon_api.modules.reconciliation.domain.enums import (
    ReconciliationAnomalyStatus,
    ReconciliationAnomalyType,
    ReconciliationRunStatus,
)
from recon_api.modules.sales.infrastructure.models import SaleRecord  # noqa: F401
from recon_api.modules.shifts.infrastructure.models import ShiftRecord  # noqa: F401


class ReconciliationRunRecord(Base):
    """One append-preserved execution for a Business Shift."""

    __tablename__ = "reconciliation_runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('RUNNING', 'COMPLETED', 'FAILED')",
            name="ck_reconciliation_runs_status",
        ),
        CheckConstraint(
            "(status = 'RUNNING' AND completed_at IS NULL) OR "
            "(status IN ('COMPLETED', 'FAILED') AND completed_at IS NOT NULL)",
            name="ck_reconciliation_runs_completion_consistent",
        ),
        CheckConstraint(
            "char_length(btrim(request_id)) > 0",
            name="ck_reconciliation_runs_request_id_not_blank",
        ),
        UniqueConstraint("id", "business_id", name="uq_reconciliation_runs_id_business_id"),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_reconciliation_runs_shift_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "created_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name="fk_reconciliation_runs_creator_membership",
        ),
        Index(
            "ix_reconciliation_runs_business_shift_completed",
            "business_id",
            "shift_id",
            "status",
            "completed_at",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by_user_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    request_id: Mapped[str] = mapped_column(String(128), nullable=False)
    cash_close_difference: Mapped[Decimal | None] = mapped_column(Numeric(19, 4), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> ReconciliationRun:
        return ReconciliationRun(
            id=self.id,
            business_id=self.business_id,
            shift_id=self.shift_id,
            status=ReconciliationRunStatus(self.status),
            started_at=self.started_at,
            completed_at=self.completed_at,
            created_by_user_id=self.created_by_user_id,
            request_id=self.request_id,
            cash_close_difference=self.cash_close_difference,
            created_at=self.created_at,
        )


class ReconciliationAnomalyRecord(Base):
    """One immutable anomaly in a durable reconciliation snapshot."""

    __tablename__ = "reconciliation_anomalies"
    __table_args__ = (
        CheckConstraint(
            "type IN ('SALE_WITHOUT_PAYMENT', 'PAYMENT_WITHOUT_SALE', "
            "'POSSIBLE_DUPLICATE_PAYMENT', 'CONFIRMED_DUPLICATE_PAYMENT', "
            "'PAYMENT_AMOUNT_MISMATCH', 'DECLARED_METHOD_MISMATCH')",
            name="ck_reconciliation_anomalies_type",
        ),
        CheckConstraint("status = 'OPEN'", name="ck_reconciliation_anomalies_status"),
        CheckConstraint(
            "expected_amount IS NULL OR expected_amount >= 0",
            name="ck_reconciliation_anomalies_expected_non_negative",
        ),
        CheckConstraint(
            "observed_amount IS NULL OR observed_amount >= 0",
            name="ck_reconciliation_anomalies_observed_non_negative",
        ),
        CheckConstraint(
            "currency IS NULL OR currency ~ '^[A-Z]{3}$'",
            name="ck_reconciliation_anomalies_currency_iso_format",
        ),
        CheckConstraint(
            "jsonb_typeof(details_json) = 'object' AND details_json ? 'reason_code'",
            name="ck_reconciliation_anomalies_details",
        ),
        ForeignKeyConstraint(
            ["reconciliation_run_id", "business_id"],
            ["reconciliation_runs.id", "reconciliation_runs.business_id"],
            name="fk_reconciliation_anomalies_run_business",
        ),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_reconciliation_anomalies_shift_business",
        ),
        ForeignKeyConstraint(
            ["sale_id", "business_id"],
            ["sales.id", "sales.business_id"],
            name="fk_reconciliation_anomalies_sale_business",
        ),
        ForeignKeyConstraint(
            ["payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_reconciliation_anomalies_payment_business",
        ),
        ForeignKeyConstraint(
            ["related_payment_id", "business_id"],
            ["payments.id", "payments.business_id"],
            name="fk_reconciliation_anomalies_related_payment_business",
        ),
        Index(
            "ix_reconciliation_anomalies_business_run_type",
            "business_id",
            "reconciliation_run_id",
            "type",
        ),
        UniqueConstraint(
            "id",
            "business_id",
            name="uq_reconciliation_anomalies_id_business_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    reconciliation_run_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    type: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    sale_id: Mapped[UUID | None] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=True)
    payment_id: Mapped[UUID | None] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=True)
    related_payment_id: Mapped[UUID | None] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=True
    )
    expected_amount: Mapped[Decimal | None] = mapped_column(Numeric(19, 4), nullable=True)
    observed_amount: Mapped[Decimal | None] = mapped_column(Numeric(19, 4), nullable=True)
    currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    details_json: Mapped[dict[str, AnomalyDetailValue]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(
        self, resolution: ReconciliationAnomalyResolution | None = None
    ) -> ReconciliationAnomaly:
        return ReconciliationAnomaly(
            id=self.id,
            business_id=self.business_id,
            reconciliation_run_id=self.reconciliation_run_id,
            shift_id=self.shift_id,
            type=ReconciliationAnomalyType(self.type),
            status=(
                ReconciliationAnomalyStatus.RESOLVED
                if resolution is not None
                else ReconciliationAnomalyStatus(self.status)
            ),
            sale_id=self.sale_id,
            payment_id=self.payment_id,
            related_payment_id=self.related_payment_id,
            expected_amount=self.expected_amount,
            observed_amount=self.observed_amount,
            currency=self.currency,
            details=dict(self.details_json),
            created_at=self.created_at,
            resolution=resolution,
        )


class ReconciliationAnomalyResolutionRecord(Base):
    """One append-only human resolution of a reconciliation anomaly."""

    __tablename__ = "reconciliation_anomaly_resolutions"
    __table_args__ = (
        UniqueConstraint(
            "anomaly_id",
            name="uq_reconciliation_anomaly_resolutions_anomaly_id",
        ),
        CheckConstraint(
            "char_length(btrim(reason)) >= 3 AND char_length(reason) <= 500",
            name="ck_reconciliation_anomaly_resolutions_reason_not_blank",
        ),
        ForeignKeyConstraint(
            ["shift_id", "business_id"],
            ["shifts.id", "shifts.business_id"],
            name="fk_reconciliation_anomaly_resolutions_shift_business",
        ),
        ForeignKeyConstraint(
            ["reconciliation_run_id", "business_id"],
            ["reconciliation_runs.id", "reconciliation_runs.business_id"],
            name="fk_reconciliation_anomaly_resolutions_run_business",
        ),
        ForeignKeyConstraint(
            ["anomaly_id", "business_id"],
            ["reconciliation_anomalies.id", "reconciliation_anomalies.business_id"],
            name="fk_reconciliation_anomaly_resolutions_anomaly_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "resolved_by_user_id"],
            ["memberships.business_id", "memberships.user_id"],
            name="fk_reconciliation_anomaly_resolutions_resolver_membership",
        ),
        Index(
            "ix_reconciliation_anomaly_resolutions_business_shift",
            "business_id",
            "shift_id",
        ),
        Index(
            "ix_reconciliation_anomaly_resolutions_business_run",
            "business_id",
            "reconciliation_run_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    business_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), ForeignKey("businesses.id"), nullable=False
    )
    shift_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    reconciliation_run_id: Mapped[UUID] = mapped_column(
        PostgreSQLUUID(as_uuid=True), nullable=False
    )
    anomaly_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    resolved_by_user_id: Mapped[UUID] = mapped_column(PostgreSQLUUID(as_uuid=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    resolved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    def to_entity(self) -> ReconciliationAnomalyResolution:
        return ReconciliationAnomalyResolution(
            id=self.id,
            business_id=self.business_id,
            shift_id=self.shift_id,
            reconciliation_run_id=self.reconciliation_run_id,
            anomaly_id=self.anomaly_id,
            resolved_by_user_id=self.resolved_by_user_id,
            reason=self.reason,
            resolved_at=self.resolved_at,
            created_at=self.created_at,
        )
