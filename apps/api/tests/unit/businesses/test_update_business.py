"""Unit tests for audited Business administration updates."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest

from recon_api.modules.audit.application.ports import AuditWriter
from recon_api.modules.audit.domain.entities import AuditEvent
from recon_api.modules.businesses.application.ports import BusinessAdministrationRepository
from recon_api.modules.businesses.application.update_business import UpdateBusiness
from recon_api.modules.businesses.domain.entities import Business
from recon_api.modules.businesses.domain.enums import BusinessOperatingMode, BusinessWorkflowMode
from recon_api.modules.businesses.domain.errors import BusinessNotFoundError


class InMemoryAuditWriter(AuditWriter):
    def __init__(self) -> None:
        self.events: list[AuditEvent] = []

    async def append(self, event: AuditEvent) -> None:
        self.events.append(event)


class InMemoryBusinessAdminRepository(BusinessAdministrationRepository):
    def __init__(self) -> None:
        self.businesses: dict[UUID, Business] = {}

    async def get_for_update(self, *, business_id: UUID) -> Business | None:
        return self.businesses.get(business_id)

    async def update(self, business: Business) -> Business:
        self.businesses[business.id] = business
        return business


@pytest.mark.anyio
async def test_update_business_success_and_audit() -> None:
    repo = InMemoryBusinessAdminRepository()
    audit = InMemoryAuditWriter()
    biz_id = uuid4()
    actor_id = uuid4()
    now = datetime.now(UTC)

    initial = Business(
        id=biz_id,
        name="Original Name",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.SOLO,
        created_at=now,
        updated_at=now,
    )
    repo.businesses[biz_id] = initial

    use_case = UpdateBusiness(repo, audit)
    updated = await use_case.execute(
        business_id=biz_id,
        actor_user_id=actor_id,
        request_id="req-biz-1",
        name="  Updated SaaS Platform  ",
        timezone="America/Bogota",
        operating_mode=BusinessOperatingMode.TEAM,
        workflow_mode=BusinessWorkflowMode.DIGITAL_ONLY,
    )

    assert updated.name == "Updated SaaS Platform"
    assert updated.timezone == "America/Bogota"
    assert updated.operating_mode == BusinessOperatingMode.TEAM
    assert updated.workflow_mode == BusinessWorkflowMode.DIGITAL_ONLY
    # INVARIANT: Currency remains immutable PEN
    assert updated.currency == "PEN"

    assert len(audit.events) == 1
    event = audit.events[0]
    assert event.action == "BUSINESS_UPDATED"
    assert event.entity_type == "Business"
    assert event.entity_id == biz_id
    assert event.actor_user_id == actor_id
    assert event.before is not None and event.after is not None
    assert event.before["name"] == "Original Name"
    assert event.before["currency"] == "PEN"
    assert event.after["name"] == "Updated SaaS Platform"
    assert event.after["currency"] == "PEN"
    assert event.before["workflow_mode"] == "FULL"
    assert event.after["workflow_mode"] == "DIGITAL_ONLY"


@pytest.mark.anyio
async def test_update_business_rejects_blank_name() -> None:
    repo = InMemoryBusinessAdminRepository()
    audit = InMemoryAuditWriter()
    biz_id = uuid4()
    now = datetime.now(UTC)

    repo.businesses[biz_id] = Business(
        id=biz_id,
        name="Valid Name",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.SOLO,
        created_at=now,
        updated_at=now,
    )

    use_case = UpdateBusiness(repo, audit)
    with pytest.raises(ValueError, match="Business name cannot be blank"):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-blank",
            name="   ",
        )


@pytest.mark.anyio
async def test_update_business_rejects_invalid_timezone() -> None:
    repo = InMemoryBusinessAdminRepository()
    audit = InMemoryAuditWriter()
    biz_id = uuid4()
    now = datetime.now(UTC)

    repo.businesses[biz_id] = Business(
        id=biz_id,
        name="Valid Name",
        currency="PEN",
        timezone="America/Lima",
        operating_mode=BusinessOperatingMode.SOLO,
        created_at=now,
        updated_at=now,
    )

    use_case = UpdateBusiness(repo, audit)
    with pytest.raises(ValueError, match="Timezone must be a valid IANA"):
        await use_case.execute(
            business_id=biz_id,
            actor_user_id=uuid4(),
            request_id="req-tz",
            timezone="Mars/Olympus_Mons",
        )


@pytest.mark.anyio
async def test_update_business_non_existent_raises_404() -> None:
    repo = InMemoryBusinessAdminRepository()
    audit = InMemoryAuditWriter()
    use_case = UpdateBusiness(repo, audit)

    with pytest.raises(BusinessNotFoundError):
        await use_case.execute(
            business_id=uuid4(),
            actor_user_id=uuid4(),
            request_id="req-not-found",
            name="Some Name",
        )
