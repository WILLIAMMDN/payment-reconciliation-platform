"""Commands and tenant-safe reads for external POS integrations."""

import hashlib
import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.branches.domain.errors import BranchNotFoundError
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import CurrencyMismatchError
from recon_api.modules.payments.domain.enums import PaymentMethod
from recon_api.modules.payments.domain.errors import PaymentNotFoundError
from recon_api.modules.payments.infrastructure.models import (
    PaymentEvidenceRecord,
    PaymentRecord,
)
from recon_api.modules.pos_integrations.domain.enums import (
    ExternalSaleMatchSource,
    PosIntegrationStatus,
)
from recon_api.modules.pos_integrations.domain.errors import (
    ExternalSaleCashPaymentError,
    ExternalSaleConflictError,
    ExternalSaleNotFoundError,
    ExternalSalePaymentMatchConflictError,
    ExternalSalePaymentMismatchError,
    PosIntegrationNameConflictError,
    PosIntegrationNotFoundError,
    PosLocationMappingConflictError,
    PosLocationMappingNotFoundError,
)
from recon_api.modules.pos_integrations.infrastructure.models import (
    ExternalSaleItemRecord,
    ExternalSalePaymentMatchRecord,
    ExternalSaleRecord,
    PosIntegrationRecord,
    PosLocationMappingRecord,
)
from recon_api.modules.registers.domain.errors import RegisterNotFoundError
from recon_api.modules.registers.infrastructure.models import RegisterRecord


def _timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def external_sale_payload_hash(
    *,
    external_sale_id: str,
    receipt_number: str | None,
    external_branch_key: str,
    external_register_key: str,
    total_amount: Decimal,
    currency: str,
    occurred_at: datetime,
    items: list[dict[str, Any]],
) -> str:
    """Hash normalized source facts so retries cannot silently mutate a sale."""
    normalized_items = [
        {
            "line_number": int(item["line_number"]),
            "external_product_id": item.get("external_product_id"),
            "sku": item.get("sku"),
            "description": str(item["description"]),
            "quantity": format(Decimal(str(item["quantity"])), "f"),
            "unit_price": f"{Decimal(str(item['unit_price'])):.2f}",
            "line_total": f"{Decimal(str(item['line_total'])):.2f}",
        }
        for item in sorted(items, key=lambda entry: int(entry["line_number"]))
    ]
    canonical = {
        "external_sale_id": external_sale_id,
        "receipt_number": receipt_number,
        "external_branch_key": external_branch_key,
        "external_register_key": external_register_key,
        "total_amount": f"{total_amount:.2f}",
        "currency": currency,
        "occurred_at": _timestamp(occurred_at),
        "items": normalized_items,
    }
    encoded = json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def _integration_body(record: PosIntegrationRecord) -> dict[str, Any]:
    return {
        "id": str(record.id),
        "business_id": str(record.business_id),
        "name": record.name,
        "provider_name": record.provider_name,
        "connection_mode": record.connection_mode,
        "status": record.status,
        "created_at": _timestamp(record.created_at),
        "updated_at": _timestamp(record.updated_at),
    }


def _mapping_body(record: PosLocationMappingRecord) -> dict[str, Any]:
    return {
        "id": str(record.id),
        "integration_id": str(record.integration_id),
        "branch_id": str(record.branch_id),
        "register_id": str(record.register_id),
        "external_branch_key": record.external_branch_key,
        "external_register_key": record.external_register_key,
        "created_at": _timestamp(record.created_at),
    }


def _match_body(record: ExternalSalePaymentMatchRecord) -> dict[str, Any]:
    return {
        "id": str(record.id),
        "external_sale_record_id": str(record.external_sale_record_id),
        "payment_id": str(record.payment_id),
        "source": record.source,
        "matched_by_user_id": str(record.matched_by_user_id),
        "matched_at": _timestamp(record.matched_at),
    }


async def _external_sale_body(
    session: AsyncSession,
    record: ExternalSaleRecord,
    *,
    include_items: bool,
) -> dict[str, Any]:
    items: list[ExternalSaleItemRecord] = []
    if include_items:
        result = await session.scalars(
            select(ExternalSaleItemRecord)
            .where(
                ExternalSaleItemRecord.business_id == record.business_id,
                ExternalSaleItemRecord.external_sale_record_id == record.id,
            )
            .order_by(ExternalSaleItemRecord.line_number)
        )
        items = list(result.all())

    match = await session.scalar(
        select(ExternalSalePaymentMatchRecord).where(
            ExternalSalePaymentMatchRecord.business_id == record.business_id,
            ExternalSalePaymentMatchRecord.external_sale_record_id == record.id,
        )
    )
    evidence_count = 0
    if match is not None:
        evidence_count = int(
            await session.scalar(
                select(func.count(PaymentEvidenceRecord.id)).where(
                    PaymentEvidenceRecord.business_id == record.business_id,
                    PaymentEvidenceRecord.payment_id == match.payment_id,
                )
            )
            or 0
        )

    return {
        "id": str(record.id),
        "business_id": str(record.business_id),
        "integration_id": str(record.integration_id),
        "mapping_id": str(record.mapping_id),
        "branch_id": str(record.branch_id),
        "register_id": str(record.register_id),
        "external_sale_id": record.external_sale_id,
        "receipt_number": record.receipt_number,
        "total_amount": f"{record.total_amount:.2f}",
        "currency": record.currency,
        "occurred_at": _timestamp(record.occurred_at),
        "imported_at": _timestamp(record.imported_at),
        "items": [
            {
                "id": str(item.id),
                "line_number": item.line_number,
                "external_product_id": item.external_product_id,
                "sku": item.sku,
                "description": item.description,
                "quantity": format(item.quantity, "f"),
                "unit_price": f"{item.unit_price:.2f}",
                "line_total": f"{item.line_total:.2f}",
            }
            for item in items
        ],
        "matched_payment_id": str(match.payment_id) if match is not None else None,
        "payment_evidence_count": evidence_count,
    }


async def _require_integration(
    session: AsyncSession,
    *,
    business_id: UUID,
    integration_id: UUID,
) -> PosIntegrationRecord:
    record = await session.scalar(
        select(PosIntegrationRecord).where(
            PosIntegrationRecord.business_id == business_id,
            PosIntegrationRecord.id == integration_id,
        )
    )
    if record is None:
        raise PosIntegrationNotFoundError(integration_id)
    return record


async def _require_external_sale(
    session: AsyncSession,
    *,
    business_id: UUID,
    sale_id: UUID,
) -> ExternalSaleRecord:
    record = await session.scalar(
        select(ExternalSaleRecord).where(
            ExternalSaleRecord.business_id == business_id,
            ExternalSaleRecord.id == sale_id,
        )
    )
    if record is None:
        raise ExternalSaleNotFoundError(sale_id)
    return record


class CreatePosIntegration:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        name: str,
        provider_name: str | None,
        connection_mode: str,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        record = PosIntegrationRecord(
            id=uuid4(),
            business_id=business_id,
            created_by_user_id=actor_user_id,
            name=name,
            provider_name=provider_name,
            connection_mode=connection_mode,
            status=PosIntegrationStatus.ACTIVE.value,
            created_at=now,
            updated_at=now,
        )
        self._session.add(record)
        try:
            await self._session.flush()
        except IntegrityError as exc:
            if "uq_pos_integrations_business_name" in str(exc.orig):
                raise PosIntegrationNameConflictError from exc
            raise
        return _integration_body(record)


class ListPosIntegrations:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(self, *, business_id: UUID) -> list[dict[str, Any]]:
        records = await self._session.scalars(
            select(PosIntegrationRecord)
            .where(PosIntegrationRecord.business_id == business_id)
            .order_by(PosIntegrationRecord.created_at, PosIntegrationRecord.id)
        )
        return [_integration_body(record) for record in records.all()]


class CreatePosLocationMapping:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        integration_id: UUID,
        branch_id: UUID,
        register_id: UUID,
        external_branch_key: str,
        external_register_key: str,
    ) -> dict[str, Any]:
        await _require_integration(
            self._session,
            business_id=business_id,
            integration_id=integration_id,
        )
        branch = await self._session.scalar(
            select(BranchRecord).where(
                BranchRecord.business_id == business_id,
                BranchRecord.id == branch_id,
            )
        )
        if branch is None:
            raise BranchNotFoundError(branch_id)
        register = await self._session.scalar(
            select(RegisterRecord).where(
                RegisterRecord.business_id == business_id,
                RegisterRecord.id == register_id,
                RegisterRecord.branch_id == branch_id,
            )
        )
        if register is None:
            raise RegisterNotFoundError(register_id)

        existing = await self._session.scalar(
            select(PosLocationMappingRecord).where(
                PosLocationMappingRecord.business_id == business_id,
                PosLocationMappingRecord.integration_id == integration_id,
                PosLocationMappingRecord.external_branch_key == external_branch_key,
                PosLocationMappingRecord.external_register_key == external_register_key,
            )
        )
        if existing is not None:
            raise PosLocationMappingConflictError

        record = PosLocationMappingRecord(
            id=uuid4(),
            business_id=business_id,
            integration_id=integration_id,
            branch_id=branch_id,
            register_id=register_id,
            external_branch_key=external_branch_key,
            external_register_key=external_register_key,
            created_at=datetime.now(UTC),
        )
        self._session.add(record)
        try:
            await self._session.flush()
        except IntegrityError as exc:
            if "uq_pos_location_external_pair" in str(exc.orig):
                raise PosLocationMappingConflictError from exc
            raise
        return _mapping_body(record)


class ListPosLocationMappings:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        integration_id: UUID,
    ) -> list[dict[str, Any]]:
        await _require_integration(
            self._session,
            business_id=business_id,
            integration_id=integration_id,
        )
        records = await self._session.scalars(
            select(PosLocationMappingRecord)
            .where(
                PosLocationMappingRecord.business_id == business_id,
                PosLocationMappingRecord.integration_id == integration_id,
            )
            .order_by(
                PosLocationMappingRecord.external_branch_key,
                PosLocationMappingRecord.external_register_key,
            )
        )
        return [_mapping_body(record) for record in records.all()]


class ImportExternalSale:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        integration_id: UUID,
        external_sale_id: str,
        receipt_number: str | None,
        external_branch_key: str,
        external_register_key: str,
        total_amount: Decimal,
        currency: str,
        occurred_at: datetime,
        items: list[dict[str, Any]],
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        integration = await _require_integration(
            self._session,
            business_id=business_id,
            integration_id=integration_id,
        )
        if integration.status != PosIntegrationStatus.ACTIVE.value:
            raise PosIntegrationNotFoundError(integration_id)
        if currency != business_currency:
            raise CurrencyMismatchError

        line_numbers = [int(item["line_number"]) for item in items]
        if len(line_numbers) != len(set(line_numbers)):
            raise ExternalSaleConflictError

        payload_hash = external_sale_payload_hash(
            external_sale_id=external_sale_id,
            receipt_number=receipt_number,
            external_branch_key=external_branch_key,
            external_register_key=external_register_key,
            total_amount=total_amount,
            currency=currency,
            occurred_at=occurred_at,
            items=items,
        )
        existing = await self._session.scalar(
            select(ExternalSaleRecord).where(
                ExternalSaleRecord.business_id == business_id,
                ExternalSaleRecord.integration_id == integration_id,
                ExternalSaleRecord.external_sale_id == external_sale_id,
            )
        )
        if existing is not None:
            if existing.payload_hash != payload_hash:
                raise ExternalSaleConflictError
            return await _external_sale_body(
                self._session,
                existing,
                include_items=True,
            )

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="IMPORT_EXTERNAL_SALE",
            target_id=f"{integration_id}:{external_sale_id}",
            actor_user_id=actor_user_id,
            payload={
                "integration_id": str(integration_id),
                "external_sale_id": external_sale_id,
                "payload_hash": payload_hash,
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        mapping = await self._session.scalar(
            select(PosLocationMappingRecord).where(
                PosLocationMappingRecord.business_id == business_id,
                PosLocationMappingRecord.integration_id == integration_id,
                PosLocationMappingRecord.external_branch_key == external_branch_key,
                PosLocationMappingRecord.external_register_key == external_register_key,
            )
        )
        if mapping is None:
            raise PosLocationMappingNotFoundError

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        now = datetime.now(UTC)
        sale = ExternalSaleRecord(
            id=uuid4(),
            business_id=business_id,
            integration_id=integration_id,
            mapping_id=mapping.id,
            branch_id=mapping.branch_id,
            register_id=mapping.register_id,
            external_sale_id=external_sale_id,
            receipt_number=receipt_number,
            total_amount=total_amount,
            currency=currency,
            occurred_at=occurred_at,
            imported_at=now,
            payload_hash=payload_hash,
        )
        self._session.add(sale)
        await self._session.flush()

        self._session.add_all(
            [
                ExternalSaleItemRecord(
                    id=uuid4(),
                    business_id=business_id,
                    external_sale_record_id=sale.id,
                    line_number=int(item["line_number"]),
                    external_product_id=item.get("external_product_id"),
                    sku=item.get("sku"),
                    description=str(item["description"]),
                    quantity=Decimal(str(item["quantity"])),
                    unit_price=Decimal(str(item["unit_price"])),
                    line_total=Decimal(str(item["line_total"])),
                    created_at=now,
                )
                for item in items
            ]
        )
        await self._session.flush()

        body = await _external_sale_body(
            self._session,
            sale,
            include_items=True,
        )
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="ExternalSale",
            entity_id=sale.id,
            action="EXTERNAL_SALE_IMPORTED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="ExternalSale",
            result_entity_id=sale.id,
        )
        return body


class ListExternalSales:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        integration_id: UUID | None,
        branch_id: UUID | None,
        limit: int,
        offset: int,
    ) -> list[dict[str, Any]]:
        statement = select(ExternalSaleRecord).where(ExternalSaleRecord.business_id == business_id)
        if integration_id is not None:
            statement = statement.where(ExternalSaleRecord.integration_id == integration_id)
        if branch_id is not None:
            statement = statement.where(ExternalSaleRecord.branch_id == branch_id)
        records = await self._session.scalars(
            statement.order_by(
                ExternalSaleRecord.occurred_at.desc(),
                ExternalSaleRecord.id.desc(),
            )
            .limit(limit)
            .offset(offset)
        )
        return [
            await _external_sale_body(
                self._session,
                record,
                include_items=False,
            )
            for record in records.all()
        ]


class GetExternalSale:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        sale_id: UUID,
    ) -> dict[str, Any]:
        record = await _require_external_sale(
            self._session,
            business_id=business_id,
            sale_id=sale_id,
        )
        return await _external_sale_body(
            self._session,
            record,
            include_items=True,
        )


class MatchExternalSalePayment:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def execute(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        sale_id: UUID,
        payment_id: UUID,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        sale = await _require_external_sale(
            self._session,
            business_id=business_id,
            sale_id=sale_id,
        )
        payment = await self._session.scalar(
            select(PaymentRecord).where(
                PaymentRecord.business_id == business_id,
                PaymentRecord.id == payment_id,
            )
        )
        if payment is None:
            raise PaymentNotFoundError(payment_id)
        if payment.method == PaymentMethod.CASH.value:
            raise ExternalSaleCashPaymentError
        if payment.amount != sale.total_amount or payment.currency != sale.currency:
            raise ExternalSalePaymentMismatchError

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="MATCH_EXTERNAL_SALE_PAYMENT",
            target_id=str(sale_id),
            actor_user_id=actor_user_id,
            payload={"sale_id": str(sale_id), "payment_id": str(payment_id)},
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        by_sale = await self._session.scalar(
            select(ExternalSalePaymentMatchRecord).where(
                ExternalSalePaymentMatchRecord.business_id == business_id,
                ExternalSalePaymentMatchRecord.external_sale_record_id == sale_id,
            )
        )
        if by_sale is not None:
            if by_sale.payment_id == payment_id:
                return _match_body(by_sale)
            raise ExternalSalePaymentMatchConflictError

        by_payment = await self._session.scalar(
            select(ExternalSalePaymentMatchRecord).where(
                ExternalSalePaymentMatchRecord.business_id == business_id,
                ExternalSalePaymentMatchRecord.payment_id == payment_id,
            )
        )
        if by_payment is not None:
            raise ExternalSalePaymentMatchConflictError

        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}
        now = datetime.now(UTC)
        record = ExternalSalePaymentMatchRecord(
            id=uuid4(),
            business_id=business_id,
            external_sale_record_id=sale_id,
            payment_id=payment_id,
            source=ExternalSaleMatchSource.MANUAL.value,
            matched_by_user_id=actor_user_id,
            matched_at=now,
        )
        self._session.add(record)
        try:
            await self._session.flush()
        except IntegrityError as exc:
            if "uq_external_sale_payment_matches_sale" in str(
                exc.orig
            ) or "uq_external_sale_payment_matches_payment" in str(exc.orig):
                raise ExternalSalePaymentMatchConflictError from exc
            raise

        body = _match_body(record)
        await record_financial_event(
            self._session,
            business_id=business_id,
            actor_user_id=actor_user_id,
            entity_type="ExternalSale",
            entity_id=sale_id,
            action="EXTERNAL_SALE_PAYMENT_MATCHED",
            occurred_at=now,
            request_id=request_id,
            after=body,
        )
        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="ExternalSalePaymentMatch",
            result_entity_id=record.id,
        )
        return body
