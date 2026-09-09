"""Cash Payment command failures."""

from http import HTTPStatus

from recon_api.core.errors.exceptions import ApplicationError


class SaleAlreadyAllocatedError(ApplicationError):
    """Raised when VS01 would create a second allocation for a Sale."""

    def __init__(self) -> None:
        super().__init__(
            code="sale_already_allocated",
            message="The sale already has a payment allocation.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The sale already has a payment allocation.",
        )


class PaymentAmountMismatchError(ApplicationError):
    """Raised when cash tender does not exactly pay the selected Sale."""

    def __init__(self) -> None:
        super().__init__(
            code="payment_amount_mismatch",
            message="The cash payment amount must equal the sale total.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The cash payment amount must equal the sale total.",
        )
