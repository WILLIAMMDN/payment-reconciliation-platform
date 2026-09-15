"""Payment and evidence vocabulary frozen for VS01 and VS02-001."""

from enum import StrEnum


class PaymentMethod(StrEnum):
    """Payment methods accepted in VS02-001."""

    CASH = "CASH"
    YAPE = "YAPE"
    PLIN = "PLIN"
    BANK_TRANSFER = "BANK_TRANSFER"


class PaymentVerificationStatus(StrEnum):
    """The sole verification state produced initially in VS01 and VS02-001."""

    RECORDED = "RECORDED"


class PaymentSource(StrEnum):
    """Origin of a Payment financial declaration."""

    QADRA_SALE = "QADRA_SALE"
    QUICK_CAPTURE = "QUICK_CAPTURE"
    EXTERNAL_SYSTEM = "EXTERNAL_SYSTEM"


class PaymentEvidenceSummaryStatus(StrEnum):
    """Payment-level evidence projection without implying bank confirmation."""

    PENDING_UPLOAD = "PENDING_UPLOAD"
    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    EXTRACTED = "EXTRACTED"
    NEEDS_REVIEW = "NEEDS_REVIEW"
    REVIEWED = "REVIEWED"


class DuplicateStatus(StrEnum):
    """Duplicate evaluation vocabulary for payments."""

    NONE = "NONE"
    POSSIBLE_DUPLICATE = "POSSIBLE_DUPLICATE"
    CONFIRMED_DUPLICATE = "CONFIRMED_DUPLICATE"
    RESOLVED_NOT_DUPLICATE = "RESOLVED_NOT_DUPLICATE"


class EvidenceStatus(StrEnum):
    """Lifecycle states of payment evidence."""

    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    EXTRACTED = "EXTRACTED"
    FAILED = "FAILED"
    REVIEWED = "REVIEWED"


class EvidenceType(StrEnum):
    """Evidence category."""

    PAYMENT_RECEIPT = "PAYMENT_RECEIPT"


class CaptureSource(StrEnum):
    """Source that produced the evidence image."""

    CAMERA = "CAMERA"
    FILE = "FILE"


class AllowedEvidenceMimeType(StrEnum):
    """Permitted image mime types for evidence upload in MVP."""

    JPEG = "image/jpeg"
    PNG = "image/png"
    WEBP = "image/webp"
