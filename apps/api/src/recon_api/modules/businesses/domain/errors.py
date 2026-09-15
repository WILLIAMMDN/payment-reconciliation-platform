"""Business access failures."""

from http import HTTPStatus
from uuid import UUID

from recon_api.core.errors.exceptions import ApplicationError


class BusinessNotFoundError(ApplicationError):
    """Raised when a Business root is unavailable inside an authorized context."""

    def __init__(self, business_id: UUID | None = None) -> None:
        detail = (
            f"Business '{business_id}' was not found."
            if business_id is not None
            else "The business was not found."
        )
        super().__init__(
            code="business_not_found",
            message=detail,
            status_code=HTTPStatus.NOT_FOUND,
            public_detail=detail,
        )


class BusinessAccessDeniedError(ApplicationError):
    """Raised when a user has no membership in the requested business."""

    def __init__(self) -> None:
        super().__init__(
            code="business_access_denied",
            message="The authenticated user has no membership in the requested business.",
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="Access to the requested business is denied.",
        )


class PermissionDeniedError(ApplicationError):
    """Raised when a user's role lacks permission for the requested action."""

    def __init__(
        self,
        *,
        action: str | None = None,
        role: str | None = None,
    ) -> None:
        message = (
            f"Role '{role}' is not authorized to perform action '{action}'."
            if action and role
            else "Operation not permitted for the active role."
        )
        super().__init__(
            code="permission_denied",
            message=message,
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="Operation not permitted for the active role.",
        )


class DuplicateInvitationError(ApplicationError):
    """Raised when a usable invitation already exists for the email."""

    def __init__(self) -> None:
        super().__init__(
            code="duplicate_invitation",
            message="A pending invitation already exists for this business and email.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="A pending invitation already exists for this email.",
        )


class InvitationNotFoundError(ApplicationError):
    """Hide whether a token or tenant-external invitation exists."""

    def __init__(self) -> None:
        super().__init__(
            code="invitation_not_found",
            message="The invitation was not found in the requested scope.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="Invitation not found.",
        )


class InvitationExpiredError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invitation_expired",
            message="The invitation has expired.",
            status_code=HTTPStatus.GONE,
            public_detail="The invitation has expired.",
        )


class InvitationRevokedError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invitation_revoked",
            message="The invitation has been revoked.",
            status_code=HTTPStatus.GONE,
            public_detail="The invitation has been revoked.",
        )


class InvitationAlreadyAcceptedError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invitation_already_accepted",
            message="The invitation was already accepted by another account.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The invitation has already been accepted.",
        )


class InvitationEmailMismatchError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invitation_email_mismatch",
            message="The authenticated email does not match the invitation email.",
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="The authenticated email does not match this invitation.",
        )


class AuthenticatedEmailRequiredError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="authenticated_email_required",
            message="The identity provider did not supply an authenticated email.",
            status_code=HTTPStatus.FORBIDDEN,
            public_detail="An authenticated email is required to accept this invitation.",
        )


class MemberAlreadyExistsError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="member_already_exists",
            message="This person already has a membership in the business.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="This person is already a member of the business.",
        )


class MembershipNotFoundError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="membership_not_found",
            message="The membership was not found in the active business.",
            status_code=HTTPStatus.NOT_FOUND,
            public_detail="Membership not found.",
        )


class OwnerMembershipProtectedError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="owner_membership_protected",
            message="OWNER memberships cannot be changed or deactivated.",
            status_code=HTTPStatus.CONFLICT,
            public_detail="The OWNER membership cannot be changed or deactivated.",
        )
