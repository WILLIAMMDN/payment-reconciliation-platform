"""Strict public schemas for reconciliation runs and anomalies."""

from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    WithJsonSchema,
    field_validator,
)

from recon_api.modules.reconciliation.domain.entities import AnomalyDetailValue
from recon_api.modules.reconciliation.domain.enums import (
    ReconciliationAnomalyStatus,
    ReconciliationAnomalyType,
    ReconciliationRunStatus,
)

ReconciliationMoney = Annotated[
    Decimal,
    PlainSerializer(lambda value: f"{value:.4f}", return_type=str, when_used="json"),
    WithJsonSchema(
        {
            "type": "string",
            "pattern": r"^-?[0-9]+\.[0-9]{4}$",
            "examples": ["150.0000"],
            "description": "Exact signed major-unit amount with four fractional digits.",
        }
    ),
]


class AnomalyResolutionCreate(BaseModel):
    """Payload to resolve one explainable Shift anomaly."""

    model_config = ConfigDict(frozen=True)

    reason: Annotated[
        str,
        Field(
            min_length=3,
            max_length=500,
            description="Human investigation reason documenting the resolution.",
        ),
    ]

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        trimmed = value.strip()
        if len(trimmed) < 3 or len(trimmed) > 500:
            raise ValueError(
                "Reason must be between 3 and 500 characters after trimming whitespace."
            )
        return trimmed


class AnomalyResolutionRead(BaseModel):
    """Read representation of a resolution inside an anomaly."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    reason: str
    resolved_by_user_id: UUID
    resolved_at: datetime


class AnomalyResolutionResponse(BaseModel):
    """Command response returned when resolving an anomaly."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    reconciliation_run_id: UUID
    anomaly_id: UUID
    resolved_by_user_id: UUID
    reason: str
    resolved_at: datetime
    created_at: datetime


class ReconciliationSummaryRead(BaseModel):
    """Safe non-causal summary of a completed run."""

    model_config = ConfigDict(frozen=True)

    total_open_anomalies: int
    counts_by_type: dict[ReconciliationAnomalyType, int]
    cash_close_difference: ReconciliationMoney | None


class ReconciliationRunRead(BaseModel):
    """Metadata and summary for one completed reconciliation snapshot."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    business_id: UUID
    shift_id: UUID
    status: ReconciliationRunStatus
    started_at: datetime
    completed_at: datetime
    created_by_user_id: UUID
    created_at: datetime
    summary: ReconciliationSummaryRead


class ReconciliationAnomalyRead(BaseModel):
    """One explainable anomaly without evidence payloads or credentials."""

    model_config = ConfigDict(frozen=True)

    id: UUID
    type: ReconciliationAnomalyType
    status: ReconciliationAnomalyStatus
    sale_id: UUID | None
    payment_id: UUID | None
    related_payment_id: UUID | None
    expected_amount: ReconciliationMoney | None
    observed_amount: ReconciliationMoney | None
    currency: str | None
    details: dict[str, AnomalyDetailValue]
    created_at: datetime
    resolution: AnomalyResolutionRead | None = None


class ShiftAnomaliesRead(BaseModel):
    """Anomalies from the latest completed run for one Shift."""

    model_config = ConfigDict(frozen=True)

    reconciliation_run_id: UUID
    shift_id: UUID
    summary: ReconciliationSummaryRead
    anomalies: list[ReconciliationAnomalyRead]
