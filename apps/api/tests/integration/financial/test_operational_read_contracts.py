"""PostgreSQL HTTP coverage for operational Sale and Payment read contracts."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.bootstrap.app_factory import create_app
from recon_api.core.config.settings import Environment, Settings
from recon_api.core.database.dependencies import get_database_session
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.businesses.domain.enums import BusinessRole
from recon_api.modules.businesses.infrastructure.models import BusinessRecord, MembershipRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.models import PaymentEvidenceRecord
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord

pytestmark = [pytest.mark.integration, pytest.mark.anyio]


@dataclass(frozen=True, slots=True)
class ReadEnvironment:
    business: BusinessRecord
    foreign_business: BusinessRecord
    owner: UserRecord
    admin: UserRecord
    worker: UserRecord
    foreign_owner: UserRecord
    outsider: UserRecord
    branch: BranchRecord
    register: RegisterRecord
    shift: ShiftRecord


async def _seed_environment(session: AsyncSession) -> ReadEnvironment:
    business = BusinessRecord(name=f"Operational reads {uuid4().hex[:8]}", currency="PEN")
    foreign_business = BusinessRecord(name=f"Foreign reads {uuid4().hex[:8]}", currency="PEN")
    owner = UserRecord()
    admin = UserRecord()
    worker = UserRecord()
    foreign_owner = UserRecord()
    outsider = UserRecord()
    session.add_all([business, foreign_business, owner, admin, worker, foreign_owner, outsider])
    await session.flush()
    session.add_all(
        [
            MembershipRecord(
                business_id=business.id,
                user_id=owner.id,
                role=BusinessRole.OWNER,
            ),
            MembershipRecord(
                business_id=business.id,
                user_id=admin.id,
                role=BusinessRole.ADMIN,
            ),
            MembershipRecord(
                business_id=business.id,
                user_id=worker.id,
                role=BusinessRole.WORKER,
            ),
            MembershipRecord(
                business_id=foreign_business.id,
                user_id=foreign_owner.id,
                role=BusinessRole.OWNER,
            ),
        ]
    )
    branch = BranchRecord(business_id=business.id, name="Main branch")
    session.add(branch)
    await session.flush()
    register = RegisterRecord(
        business_id=business.id,
        branch_id=branch.id,
        name="Main register",
        code=f"READ-{uuid4().hex[:8]}",
    )
    session.add(register)
    await session.flush()
    shift = ShiftRecord(
        business_id=business.id,
        register_id=register.id,
        opened_by_user_id=worker.id,
        opening_cash=Decimal("20.00"),
        currency="PEN",
        status="OPEN",
    )
    session.add(shift)
    await session.flush()
    return ReadEnvironment(
        business=business,
        foreign_business=foreign_business,
        owner=owner,
        admin=admin,
        worker=worker,
        foreign_owner=foreign_owner,
        outsider=outsider,
        branch=branch,
        register=register,
        shift=shift,
    )


def _app_using_session(session: AsyncSession) -> FastAPI:
    app = create_app(Settings(environment=Environment.TEST))

    async def transaction_savepoint() -> AsyncIterator[AsyncSession]:
        async with session.begin_nested():
            yield session

    app.dependency_overrides[get_database_session] = transaction_savepoint
    return app


def _headers(user_id: UUID, business_id: UUID, *, key: str | None = None) -> dict[str, str]:
    headers = {
        "X-Business-Id": str(business_id),
        "X-Development-User-Id": str(user_id),
    }
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


async def _create_sale_and_payment(
    client: AsyncClient,
    environment: ReadEnvironment,
) -> tuple[dict[str, object], dict[str, object]]:
    sale = await client.post(
        "/api/v1/sales",
        headers=_headers(
            environment.owner.id,
            environment.business.id,
            key=f"sale-{uuid4().hex}",
        ),
        json={
            "branch_id": str(environment.branch.id),
            "register_id": str(environment.register.id),
            "shift_id": str(environment.shift.id),
            "sale_number": f"READ-{uuid4().hex[:10]}",
            "total_amount": "37.45",
            "currency": "PEN",
        },
    )
    assert sale.status_code == 201, sale.text
    payment = await client.post(
        "/api/v1/payments",
        headers=_headers(
            environment.owner.id,
            environment.business.id,
            key=f"payment-{uuid4().hex}",
        ),
        json={
            "sale_id": sale.json()["id"],
            "method": "YAPE",
            "amount": "37.45",
            "currency": "PEN",
        },
    )
    assert payment.status_code == 201, payment.text
    return sale.json(), payment.json()


async def test_owner_admin_worker_can_read_operational_sale_payment_and_evidence(
    business_session: AsyncSession,
) -> None:
    environment = await _seed_environment(business_session)
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale, payment = await _create_sale_and_payment(client, environment)
        now = datetime.now(UTC)
        evidence = PaymentEvidenceRecord(
            business_id=environment.business.id,
            payment_id=UUID(str(payment["id"])),
            storage_key=(
                f"business/{environment.business.id}/payments/{payment['id']}/evidence/{uuid4()}"
            ),
            sha256="a" * 64,
            mime_type="image/png",
            size_bytes=64,
            evidence_type="PAYMENT_RECEIPT",
            capture_source="FILE",
            status="EXTRACTED",
            captured_at=now,
            created_at=now,
        )
        business_session.add(evidence)
        await business_session.flush()
        extraction = PaymentEvidenceExtractionRecord(
            business_id=environment.business.id,
            evidence_id=evidence.id,
            engine="tesseract",
            engine_version="5.5.0",
            status="EXTRACTED",
            attempts=1,
            raw_text="not returned",
            fields_json={
                "payment_method": {"value": "YAPE", "confidence": 95},
                "amount": {"value": "37.45", "confidence": 93},
                "currency": {"value": "PEN", "confidence": 91},
                "operation_code": None,
                "recipient": None,
                "occurred_at": None,
            },
            overall_confidence=93,
            error_code=None,
            started_at=now,
            completed_at=now,
            created_at=now,
        )
        business_session.add(extraction)
        await business_session.flush()

        expected_payment = {
            **payment,
            "evidence_status": "EXTRACTED",
            "evidence_count": 1,
        }

        for actor in (environment.owner, environment.admin, environment.worker):
            headers = _headers(actor.id, environment.business.id)
            current = await client.get("/api/v1/businesses/current", headers=headers)
            assert current.status_code == 200
            assert "view_sale" in current.json()["permissions"]
            assert "view_payment" in current.json()["permissions"]
            if actor.id == environment.worker.id:
                assert "view_financial_audit" not in current.json()["permissions"]

            sales = await client.get("/api/v1/sales?limit=50&offset=0", headers=headers)
            sale_detail = await client.get(f"/api/v1/sales/{sale['id']}", headers=headers)
            sale_payments = await client.get(
                f"/api/v1/sales/{sale['id']}/payments", headers=headers
            )
            payments = await client.get("/api/v1/payments?limit=50&offset=0", headers=headers)
            payment_detail = await client.get(f"/api/v1/payments/{payment['id']}", headers=headers)
            evidence_list = await client.get(
                f"/api/v1/payments/{payment['id']}/evidence", headers=headers
            )
            extraction_read = await client.get(
                f"/api/v1/payments/{payment['id']}/evidence/{evidence.id}/extraction",
                headers=headers,
            )
            reviews = await client.get(
                f"/api/v1/payments/{payment['id']}/evidence/{evidence.id}/reviews",
                headers=headers,
            )
            candidates = await client.get(
                f"/api/v1/payments/{payment['id']}/duplicate-candidates",
                headers=headers,
            )

            assert sales.status_code == 200 and sales.json()[0]["id"] == sale["id"]
            assert sale_detail.status_code == 200 and sale_detail.json() == sale
            assert sale_payments.status_code == 200
            assert sale_payments.json()[0]["id"] == payment["id"]
            assert payments.status_code == 200 and payments.json()[0]["id"] == payment["id"]
            assert payment_detail.status_code == 200 and payment_detail.json() == expected_payment
            assert evidence_list.status_code == 200
            assert evidence_list.json()[0]["id"] == str(evidence.id)
            assert extraction_read.status_code == 200
            assert extraction_read.json()["overall_confidence"] == 93
            assert "raw_text" not in extraction_read.json()
            assert reviews.status_code == 200 and reviews.json() == []
            assert candidates.status_code == 200 and candidates.json() == []

        invalid_page = await client.get(
            "/api/v1/sales?limit=101",
            headers=_headers(environment.worker.id, environment.business.id),
        )
        assert invalid_page.status_code == 422


async def test_operational_reads_hide_cross_tenant_resources_and_deny_non_members(
    business_session: AsyncSession,
) -> None:
    environment = await _seed_environment(business_session)
    app = _app_using_session(business_session)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        sale, payment = await _create_sale_and_payment(client, environment)
        foreign_headers = _headers(
            environment.foreign_owner.id,
            environment.foreign_business.id,
        )
        outsider_headers = _headers(environment.outsider.id, environment.business.id)

        cross_tenant_paths = (
            f"/api/v1/sales/{sale['id']}",
            f"/api/v1/sales/{sale['id']}/payments",
            f"/api/v1/payments/{payment['id']}",
            f"/api/v1/payments/{payment['id']}/evidence",
            f"/api/v1/payments/{payment['id']}/duplicate-candidates",
        )
        for path in cross_tenant_paths:
            response = await client.get(path, headers=foreign_headers)
            assert response.status_code == 404

        for path in ("/api/v1/sales", "/api/v1/payments", *cross_tenant_paths):
            response = await client.get(path, headers=outsider_headers)
            assert response.status_code == 403
            assert response.json()["application_code"] == "business_access_denied"
