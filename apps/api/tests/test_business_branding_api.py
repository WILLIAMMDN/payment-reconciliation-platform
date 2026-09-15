"""Business Branding HTTP contract tests independent of PostgreSQL and MinIO.

Presigning and validation are pure/local (no network I/O), so these exercise
real application and domain logic -- not just mocked dependencies -- for
everything short of persistence and object verification, which are covered
by the opt-in PostgreSQL/MinIO integration test.
"""

from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.business_branding.domain.value_objects import MAX_LOGO_SIZE_BYTES
from recon_api.modules.business_branding.infrastructure.storage import generate_final_logo_key
from recon_api.modules.businesses.domain.entities import Business, BusinessContext, Membership
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessRole
from recon_api.modules.businesses.presentation.dependencies import get_business_context
from recon_api.modules.identity_access.domain.entities import CurrentUser

pytestmark = pytest.mark.anyio


def _context(role: BusinessRole, business_id: Any = None) -> BusinessContext:
    now = datetime.now(UTC)
    user = CurrentUser(id=uuid4())
    business = Business(
        id=business_id or uuid4(),
        name="Botica Central",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.TEAM,
        created_at=now,
        updated_at=now,
    )
    return BusinessContext(
        current_user=user,
        current_business=business,
        membership=Membership(
            id=uuid4(),
            business_id=business.id,
            user_id=user.id,
            role=role,
            created_at=now,
        ),
    )


class _FakeEmptySession:
    """Stands in for a session that has never persisted a branding row."""

    async def get(self, _model: object, _ident: object) -> None:
        return None


async def _empty_session() -> Any:
    yield _FakeEmptySession()


def _install_context(app: FastAPI, context: BusinessContext) -> None:
    async def use_context() -> BusinessContext:
        return context

    app.dependency_overrides[get_business_context] = use_context


async def _client(app: FastAPI) -> AsyncClient:
    transport = ASGITransport(app=app)
    return AsyncClient(transport=transport, base_url="http://testserver")


@pytest.mark.parametrize("role", list(BusinessRole))
async def test_get_branding_returns_empty_default_for_any_active_role(
    app: FastAPI, role: BusinessRole
) -> None:
    """Reading branding is allowed for every role: workers render it on receipts too."""
    _install_context(app, _context(role))
    app.dependency_overrides[get_database_session] = _empty_session

    async with await _client(app) as client:
        response = await client.get("/api/v1/business-branding")

    assert response.status_code == 200
    body = response.json()
    assert body["display_name"] is None
    assert body["primary_color"] is None
    assert body["logo"] is None


async def test_patch_branding_denied_for_worker(app: FastAPI) -> None:
    _install_context(app, _context(BusinessRole.WORKER))

    async with await _client(app) as client:
        response = await client.patch(
            "/api/v1/business-branding", json={"display_name": "Nueva Botica"}
        )

    assert response.status_code == 403
    assert response.json()["application_code"] == "permission_denied"


@pytest.mark.parametrize("role", [BusinessRole.OWNER, BusinessRole.ADMIN])
async def test_patch_branding_rejects_invalid_hex_color_for_authorized_roles(
    app: FastAPI, role: BusinessRole
) -> None:
    """Owner and admin may manage branding, but a malformed color is still rejected."""
    _install_context(app, _context(role))

    async with await _client(app) as client:
        response = await client.patch(
            "/api/v1/business-branding", json={"primary_color": "not-a-color"}
        )

    assert response.status_code == 422


async def test_patch_branding_rejects_display_name_over_length_limit(app: FastAPI) -> None:
    _install_context(app, _context(BusinessRole.OWNER))

    async with await _client(app) as client:
        response = await client.patch("/api/v1/business-branding", json={"display_name": "x" * 201})

    assert response.status_code == 422


async def test_patch_branding_rejects_unknown_fields(app: FastAPI) -> None:
    """No arbitrary CSS/HTML/script fields may be injected through the settings payload."""
    _install_context(app, _context(BusinessRole.OWNER))

    async with await _client(app) as client:
        response = await client.patch(
            "/api/v1/business-branding",
            json={"custom_css": "body { background: url(javascript:alert(1)) }"},
        )

    assert response.status_code == 422


async def test_logo_upload_intent_denied_for_worker(app: FastAPI) -> None:
    _install_context(app, _context(BusinessRole.WORKER))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": 1024},
        )

    assert response.status_code == 403


async def test_logo_upload_intent_rejects_disallowed_mime_type(app: FastAPI) -> None:
    """SVG (and any other non-raster type) must be rejected before a URL is ever issued."""
    _install_context(app, _context(BusinessRole.OWNER))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/svg+xml", "size_bytes": 1024},
        )

    assert response.status_code == 422


async def test_logo_upload_intent_rejects_oversized_declared_size(app: FastAPI) -> None:
    _install_context(app, _context(BusinessRole.OWNER))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": MAX_LOGO_SIZE_BYTES + 1},
        )

    assert response.status_code == 422
    assert response.json()["application_code"] == "logo_payload_too_large"


@pytest.mark.parametrize("role", [BusinessRole.OWNER, BusinessRole.ADMIN])
async def test_logo_upload_intent_succeeds_and_scopes_key_to_business(
    app: FastAPI, role: BusinessRole
) -> None:
    business_id = uuid4()
    _install_context(app, _context(role, business_id=business_id))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": 1024},
        )

    assert response.status_code == 201
    body = response.json()
    prefix = f"business/{business_id}/branding/staging/"
    assert body["storage_key"].startswith(prefix)
    object_id = body["storage_key"].removeprefix(prefix)
    assert UUID(object_id)  # trailing segment is a real UUID, not attacker-controlled text
    assert body["upload_url"]


async def test_finalize_logo_denied_for_worker(app: FastAPI) -> None:
    _install_context(app, _context(BusinessRole.WORKER))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": f"business/{uuid4()}/branding/staging/{uuid4()}",
                "sha256": "a" * 64,
                "mime_type": "image/png",
                "size_bytes": 1024,
            },
        )

    assert response.status_code == 403


async def test_finalize_logo_rejects_a_storage_key_owned_by_another_business(
    app: FastAPI,
) -> None:
    """A caller cannot finalize an object under a different tenant's namespace."""
    own_business_id = uuid4()
    other_business_storage_key = f"business/{uuid4()}/branding/staging/{uuid4()}"
    _install_context(app, _context(BusinessRole.OWNER, business_id=own_business_id))

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": other_business_storage_key,
                "sha256": "a" * 64,
                "mime_type": "image/png",
                "size_bytes": 1024,
            },
        )

    assert response.status_code == 422
    assert response.json()["application_code"] == "invalid_logo_storage_key"


async def test_finalize_logo_rejects_a_final_category_key(app: FastAPI) -> None:
    """The finalize endpoint only accepts a `staging` key, never an already-final `logo` key."""
    business_id = uuid4()
    _install_context(app, _context(BusinessRole.OWNER, business_id=business_id))
    already_final_key = generate_final_logo_key(business_id)

    async with await _client(app) as client:
        response = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": already_final_key,
                "sha256": "a" * 64,
                "mime_type": "image/png",
                "size_bytes": 1024,
            },
        )

    assert response.status_code == 422
    assert response.json()["application_code"] == "invalid_logo_storage_key"
