"""External POS integration failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class ExternalSystemNotFoundError(ApplicationError):
    def __init__(self, external_system_id: UUID | None = None) -> None:
        detail = "The external POS connection was not found in the active business."
        if external_system_id is not None:
            detail = (
                f"External POS connection '{external_system_id}' was not found "
                "in the active business."
            )
        super().__init__(
            code="external_system_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class ExternalLocationMappingNotFoundError(ApplicationError):
    def __init__(self) -> None:
        detail = "No branch/register mapping exists for the external POS location."
        super().__init__(
            code="external_location_mapping_not_found",
            message=detail,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=detail,
        )


class ExternalSaleNotFoundError(ApplicationError):
    def __init__(self, external_sale_id: UUID | None = None) -> None:
        detail = "The external sale was not found in the active business."
        if external_sale_id is not None:
            detail = f"External sale '{external_sale_id}' was not found in the active business."
        super().__init__(
            code="external_sale_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class ExternalSaleConflictError(ApplicationError):
    def __init__(self) -> None:
        detail = "The external sale identifier already exists with different financial data."
        super().__init__(
            code="external_sale_conflict",
            message=detail,
            status_code=HTTPStatus.CONFLICT,
            public_detail=detail,
        )


class ExternalSaleAmountMismatchError(ApplicationError):
    def __init__(self) -> None:
        detail = (
            "The digital payment amount must equal the external sale total "
            "for this first integration slice."
        )
        super().__init__(
            code="external_sale_payment_amount_mismatch",
            message=detail,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            public_detail=detail,
        )
