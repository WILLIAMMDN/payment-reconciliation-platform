"""POS integration application failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class PosIntegrationNotFoundError(ApplicationError):
    def __init__(self, integration_id: UUID | None = None) -> None:
        detail = "The POS integration was not found in the active business."
        if integration_id is not None:
            detail = f"POS integration '{integration_id}' was not found in the active business."
        super().__init__(
            code="pos_integration_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class PosIntegrationNameConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="pos_integration_name_conflict",
            message="A POS integration with this name already exists.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="A POS integration with this name already exists.",
        )


class PosLocationMappingConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="pos_location_mapping_conflict",
            message="This external branch/register mapping already exists.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="This external branch/register mapping already exists.",
        )


class PosLocationMappingNotFoundError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="pos_location_mapping_not_found",
            message="No Qadra branch/register mapping exists for this external sale.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=(
                "Configure the external branch and register mapping before importing this sale."
            ),
        )


class ExternalSaleNotFoundError(ApplicationError):
    def __init__(self, sale_id: UUID | None = None) -> None:
        detail = "The external sale was not found in the active business."
        if sale_id is not None:
            detail = f"External sale '{sale_id}' was not found in the active business."
        super().__init__(
            code="external_sale_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class ExternalSaleConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="external_sale_conflict",
            message="The external sale identifier already exists with different financial data.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="This external sale was already imported with different data.",
        )


class ExternalSalePaymentMismatchError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="external_sale_payment_mismatch",
            message="Payment amount or currency does not match the external sale.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The payment amount and currency must match the external sale.",
        )


class ExternalSalePaymentMatchConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="external_sale_payment_match_conflict",
            message="The external sale or payment is already matched elsewhere.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The external sale or payment is already associated with another record.",
        )


class ExternalSaleCashPaymentError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="external_sale_cash_payment_not_supported",
            message="External POS matching is limited to digital payments.",
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail="Only digital payments can be associated with an external POS sale.",
        )
