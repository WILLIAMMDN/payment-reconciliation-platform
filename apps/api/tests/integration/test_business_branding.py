"""PostgreSQL and MinIO integration tests for the business_branding module."""

import hashlib
import os

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.boundary import Database
from recon_api.core.database.dependencies import get_database
from recon_api.modules.business_branding.infrastructure.storage import (
    S3CompatibleBrandingStorageAdapter,
)
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.financial_controls.infrastructure.models import AuditEventRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]

TINY_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02"
    b"\xfe\xdc\xccY\xe7\x00\x00\x00\x00IEND\xaeB`\x82"
)
TINY_PNG_SHA256 = hashlib.sha256(TINY_PNG_BYTES).hexdigest()
TINY_PNG_SIZE = len(TINY_PNG_BYTES)

# A well-formed SVG carrying an inline script -- must never be accepted as a logo,
# even if the client declares it (falsely) as image/png.
SVG_XSS_PAYLOAD = b"<svg onload='alert(1)' xmlns='http://www.w3.org/2000/svg'></svg>"
SVG_XSS_SHA256 = hashlib.sha256(SVG_XSS_PAYLOAD).hexdigest()


@pytest.fixture(scope="module", autouse=True)
def ensure_minio_bucket() -> None:
    if os.getenv("RUN_DATABASE_INTEGRATION_TESTS") != "1":
        pytest.skip(
            "set RUN_DATABASE_INTEGRATION_TESTS=1 to run PostgreSQL and MinIO integration tests"
        )
    settings = Settings(environment=Environment.TEST, s3_auto_provision=True)
    adapter = S3CompatibleBrandingStorageAdapter(
        endpoint_url=settings.s3_endpoint_url,
        region=settings.s3_region,
        bucket=settings.s3_branding_bucket,
        access_key=settings.s3_access_key,
        secret_key=settings.s3_secret_key,
    )
    adapter.provision_storage(allowed_origins=settings.cors_allowed_origins)


def _app_using_database(database: Database) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST, s3_auto_provision=True))

    async def use_test_database() -> Database:
        return database

    app.dependency_overrides[get_database] = use_test_database
    return app


async def _persist_business_with_role(
    database: Database, *, role: BusinessRole, name: str
) -> tuple[UserRecord, BusinessRecord]:
    async with database.transaction() as session:
        user = UserRecord()
        business = BusinessRecord(name=name)
        session.add_all([user, business])
        await session.flush()
        session.add(MembershipRecord(business_id=business.id, user_id=user.id, role=role))
        await session.flush()
        return user, business


def _headers(user_id: object, business_id: object) -> dict[str, str]:
    return {
        "X-Business-Id": str(business_id),
        "X-Development-User-Id": str(user_id),
    }


async def _put_to_presigned_url(upload_url: str, content: bytes, mime_type: str) -> httpx.Response:
    async with httpx.AsyncClient() as http_client:
        return await http_client.put(
            upload_url, content=content, headers={"Content-Type": mime_type}
        )


async def test_full_logo_upload_lifecycle_persists_and_serves_signed_url(
    database: Database,
) -> None:
    user, business = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="Logo Lifecycle Business"
    )
    app = _app_using_database(database)
    headers = _headers(user.id, business.id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        intent_res = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": TINY_PNG_SIZE},
            headers=headers,
        )
        assert intent_res.status_code == 201
        intent = intent_res.json()
        assert intent["storage_key"].startswith(f"business/{business.id}/branding/staging/")

        put_res = await _put_to_presigned_url(intent["upload_url"], TINY_PNG_BYTES, "image/png")
        assert put_res.status_code in (200, 204)

        finalize_res = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": intent["storage_key"],
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
            },
            headers=headers,
        )
        assert finalize_res.status_code == 200
        finalized = finalize_res.json()
        assert finalized["logo"]["mime_type"] == "image/png"
        assert finalized["logo"]["size_bytes"] == TINY_PNG_SIZE
        assert finalized["logo"]["url"]
        assert "/branding/logo/" in finalized["logo"]["url"]

        get_res = await client.get("/api/v1/business-branding", headers=headers)
        assert get_res.status_code == 200
        current = get_res.json()
        assert current["logo"]["size_bytes"] == TINY_PNG_SIZE
        assert current["logo"]["url"]  # a fresh signed URL is issued on every read


async def test_finalize_rejects_mime_spoofed_upload(database: Database) -> None:
    """An SVG uploaded and declared as image/png must be rejected after real byte sniffing."""
    user, business = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="Spoof Attempt Business"
    )
    app = _app_using_database(database)
    headers = _headers(user.id, business.id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        intent_res = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": len(SVG_XSS_PAYLOAD)},
            headers=headers,
        )
        assert intent_res.status_code == 201
        intent = intent_res.json()

        put_res = await _put_to_presigned_url(intent["upload_url"], SVG_XSS_PAYLOAD, "image/png")
        assert put_res.status_code in (200, 204)

        finalize_res = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": intent["storage_key"],
                "sha256": SVG_XSS_SHA256,
                "mime_type": "image/png",
                "size_bytes": len(SVG_XSS_PAYLOAD),
            },
            headers=headers,
        )
        assert finalize_res.status_code == 422
        assert finalize_res.json()["application_code"] == "logo_mime_spoofed"

        # The forged upload must never become the business's current logo.
        get_res = await client.get("/api/v1/business-branding", headers=headers)
        assert get_res.json()["logo"] is None


async def test_worker_cannot_manage_branding_but_owner_and_admin_can(database: Database) -> None:
    owner, business = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="RBAC Branding Business"
    )
    async with database.transaction() as session:
        admin = UserRecord()
        worker = UserRecord()
        session.add_all([admin, worker])
        await session.flush()
        session.add_all(
            [
                MembershipRecord(
                    business_id=business.id, user_id=admin.id, role=BusinessRole.ADMIN
                ),
                MembershipRecord(
                    business_id=business.id, user_id=worker.id, role=BusinessRole.WORKER
                ),
            ]
        )
        await session.flush()

    app = _app_using_database(database)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        worker_res = await client.patch(
            "/api/v1/business-branding",
            json={"display_name": "Intento no autorizado"},
            headers=_headers(worker.id, business.id),
        )
        assert worker_res.status_code == 403

        owner_res = await client.patch(
            "/api/v1/business-branding",
            json={"display_name": "Nombre del Owner"},
            headers=_headers(owner.id, business.id),
        )
        assert owner_res.status_code == 200
        assert owner_res.json()["display_name"] == "Nombre del Owner"

        admin_res = await client.patch(
            "/api/v1/business-branding",
            json={"display_name": "Nombre del Admin", "primary_color": "#255DFF"},
            headers=_headers(admin.id, business.id),
        )
        assert admin_res.status_code == 200
        assert admin_res.json()["display_name"] == "Nombre del Admin"
        assert admin_res.json()["primary_color"] == "#255DFF"


async def test_settings_update_writes_audit_event_without_binary_content(
    database: Database,
) -> None:
    user, business = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="Audited Branding Business"
    )
    app = _app_using_database(database)
    headers = _headers(user.id, business.id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.patch(
            "/api/v1/business-branding",
            json={"receipt_footer_text": "Gracias por su preferencia"},
            headers=headers,
        )
        assert response.status_code == 200

    async with database.transaction() as session:
        event = (
            await session.execute(
                select(AuditEventRecord).where(
                    AuditEventRecord.business_id == business.id,
                    AuditEventRecord.action == "BUSINESS_BRANDING_UPDATED",
                )
            )
        ).scalar_one()
        assert event.after_json is not None
        assert event.after_json["receipt_footer_text"] == "Gracias por su preferencia"
        assert "logo_storage_key" in event.after_json
        # Metadata only: no field on the aggregate ever carries raw bytes.
        assert all(not isinstance(v, bytes) for v in event.after_json.values())


async def test_business_cannot_see_another_businesss_logo(database: Database) -> None:
    """Tenant isolation: business B's branding read never leaks business A's logo."""
    owner_a, business_a = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="Tenant A"
    )
    owner_b, business_b = await _persist_business_with_role(
        database, role=BusinessRole.OWNER, name="Tenant B"
    )
    app = _app_using_database(database)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        intent_res = await client.post(
            "/api/v1/business-branding/logo/upload-intent",
            json={"mime_type": "image/png", "size_bytes": TINY_PNG_SIZE},
            headers=_headers(owner_a.id, business_a.id),
        )
        intent = intent_res.json()
        await _put_to_presigned_url(intent["upload_url"], TINY_PNG_BYTES, "image/png")
        finalize_res = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": intent["storage_key"],
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
            },
            headers=_headers(owner_a.id, business_a.id),
        )
        assert finalize_res.status_code == 200

        # Business B has never uploaded anything: it must see its own empty identity.
        b_view = await client.get(
            "/api/v1/business-branding", headers=_headers(owner_b.id, business_b.id)
        )
        assert b_view.status_code == 200
        assert b_view.json()["logo"] is None

        # Business B cannot finalize against business A's staging object either.
        cross_tenant_res = await client.post(
            "/api/v1/business-branding/logo",
            json={
                "storage_key": intent["storage_key"],
                "sha256": TINY_PNG_SHA256,
                "mime_type": "image/png",
                "size_bytes": TINY_PNG_SIZE,
            },
            headers=_headers(owner_b.id, business_b.id),
        )
        assert cross_tenant_res.status_code == 422
        assert cross_tenant_res.json()["application_code"] == "invalid_logo_storage_key"
