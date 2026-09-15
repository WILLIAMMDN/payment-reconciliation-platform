"""SQLAlchemy subscription query repository."""

from collections import defaultdict
from collections.abc import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.subscriptions.application.ports import SubscriptionRepository
from recon_api.modules.subscriptions.domain.entities import (
    BusinessSubscription,
    Entitlement,
    Plan,
)
from recon_api.modules.subscriptions.infrastructure.models import (
    BusinessSubscriptionRecord,
    PlanEntitlementRecord,
    PlanRecord,
)


class SqlAlchemySubscriptionRepository(SubscriptionRepository):
    """Tenant-safe current subscription and global catalog queries."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_current(self, business_id: UUID) -> BusinessSubscription | None:
        statement = (
            select(BusinessSubscriptionRecord, PlanRecord)
            .join(PlanRecord, PlanRecord.id == BusinessSubscriptionRecord.plan_id)
            .where(BusinessSubscriptionRecord.business_id == business_id)
        )
        row = (await self._session.execute(statement)).one_or_none()
        if row is None:
            return None
        subscription_record, plan_record = row
        entitlements = await self._entitlements_for_plan_ids((plan_record.id,))
        plan = self._to_plan(plan_record, tuple(entitlements.get(plan_record.id, ())))
        return BusinessSubscription(
            id=subscription_record.id,
            business_id=subscription_record.business_id,
            plan=plan,
            status=subscription_record.status,
            created_at=subscription_record.created_at,
            updated_at=subscription_record.updated_at,
        )

    async def list_visible_plans(self) -> Sequence[Plan]:
        statement = (
            select(PlanRecord)
            .where(PlanRecord.is_visible.is_(True), PlanRecord.is_active.is_(True))
            .order_by(PlanRecord.sort_order, PlanRecord.display_name, PlanRecord.id)
        )
        records = list((await self._session.scalars(statement)).all())
        entitlements = await self._entitlements_for_plan_ids(tuple(record.id for record in records))
        return [self._to_plan(record, tuple(entitlements.get(record.id, ()))) for record in records]

    async def _entitlements_for_plan_ids(
        self, plan_ids: tuple[UUID, ...]
    ) -> dict[UUID, list[Entitlement]]:
        grouped: dict[UUID, list[Entitlement]] = defaultdict(list)
        if not plan_ids:
            return grouped
        statement = (
            select(PlanEntitlementRecord)
            .where(PlanEntitlementRecord.plan_id.in_(plan_ids))
            .order_by(
                PlanEntitlementRecord.plan_id,
                PlanEntitlementRecord.sort_order,
                PlanEntitlementRecord.key,
            )
        )
        records = (await self._session.scalars(statement)).all()
        for record in records:
            grouped[record.plan_id].append(self._to_entitlement(record))
        return grouped

    @staticmethod
    def _to_entitlement(record: PlanEntitlementRecord) -> Entitlement:
        return Entitlement(
            id=record.id,
            plan_id=record.plan_id,
            key=record.key,
            display_name=record.display_name,
            description=record.description,
            value_type=record.value_type,
            boolean_value=record.boolean_value,
            limit_value=record.limit_value,
            is_visible=record.is_visible,
            sort_order=record.sort_order,
        )

    @staticmethod
    def _to_plan(record: PlanRecord, entitlements: tuple[Entitlement, ...]) -> Plan:
        return Plan(
            id=record.id,
            code=record.code,
            display_name=record.display_name,
            description=record.description,
            is_active=record.is_active,
            is_visible=record.is_visible,
            sort_order=record.sort_order,
            created_at=record.created_at,
            updated_at=record.updated_at,
            entitlements=entitlements,
        )
