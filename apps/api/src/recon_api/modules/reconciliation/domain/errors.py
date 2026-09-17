"""Stable reconciliation read failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class ReconciliationNotFoundError(ApplicationError):
    """Raised when a Shift has no completed reconciliation snapshot."""

    def __init__(self) -> None:
        super().__init__(
            code="reconciliation_not_found",
            message="No completed reconciliation exists for the requested shift.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="No completed reconciliation exists for the requested shift.",
        )


class ReconciliationAnomalyNotFoundError(ApplicationError):
    """Raised when a reconciliation anomaly does not exist in the shift/business context."""

    def __init__(self, anomaly_id: UUID) -> None:
        super().__init__(
            code="anomaly_not_found",
            message=f"Reconciliation anomaly {anomaly_id} does not exist for the requested shift.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="Reconciliation anomaly does not exist for the requested shift.",
        )


class AnomalyAlreadyResolvedError(ApplicationError):
    """Raised when attempting to resolve an anomaly that has already been resolved."""

    def __init__(self, anomaly_id: UUID) -> None:
        super().__init__(
            code="anomaly_already_resolved",
            message=f"Reconciliation anomaly {anomaly_id} has already been resolved.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="Reconciliation anomaly has already been resolved.",
        )


class InvalidResolutionReasonError(ApplicationError):
    """Raised when the resolution reason does not meet domain length or content requirements."""

    def __init__(self) -> None:
        super().__init__(
            code="invalid_resolution_reason",
            message="Resolution reason must be a non-empty string between 3 and 500 characters.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=(
                "Resolution reason must be a non-empty string between 3 and 500 characters."
            ),
        )
