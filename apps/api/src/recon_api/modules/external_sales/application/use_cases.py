"""Use cases for external POS configuration, sale import, and payment association."""

import hashlib
import json
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.external_sales.domain.errors import (
    ExternalLocationMappingNotFoundError,
    ExternalSaleAmountMismatchError,
    ExternalSaleConflictError,
    ExternalSaleNotFoundError,
    ExternalSystemNotFoundError,
)
from recon_api.modules.external_sales.infrastructure.models import (
    ExternalLocationMappingRecord,
    ExternalSaleItemRecord,
    ExternalSaleRecord,
    ExternalSystemRecord,
)
from recon_api.modules.financial_controls.application.service import (
    CommandIdentity,
    claim_command,
    complete_command,
    find_completed_command,
    record_financial_event,
)
from recon_api.modules.financial_controls.domain.errors import CurrencyMismatchError
from recon_api.modules.payments.application.use_cases import payment_response
from recon_api.modules.payments.domain.entities import Payment
from recon_api.modules.payments.domain.enums import (
    DuplicateStatus,
    PaymentMethod,
    PaymentSource,
    PaymentVerificationStatus,
)
from recon_api.modules.payments.domain.errors import (
    ClientCaptureConflictError,
    InvalidPaymentAmountError,
    StandaloneCashPaymentNotAllowedError,
)
from recon_api.modules.payments.infrastructure.repositories import SqlAlchemyPaymentRepository
from recon_api.modules.registers.infrastructure.models import RegisterRecord


def _items_fingerprint(items: list[dict[str, Any]]) -> str:
    """Hash the normalized POS item identity used by immutable import/idempotency checks."""
    normalized: list[dict[str, str | int | None]] = []
    seen_lines: set[int] = set()
    for item in sorted(items, key=lambda value: int(value["line_number"])):
        line_number = int(item["line_number"])
        if line_number in seen_lines:
            raise ExternalSaleConflictError()
        seen_lines.add(line_number)
        unit_price = item.get("unit_price")
        normalized.append(
            {
                "line_number": line_number,
                "external_product_id": (
                    str(item["external_product_id"]) if item.get("external_product_id") else None
                ),
                "sku": str(item["sku"]) if item.get("sku") else None,
                "description": str(item["description"]).strip(),
                "quantity": format(Decimal(str(item["quantity"])), "f"),
                "unit_price": f"{Decimal(str(unit_price)):.2f}" if unit_price is not None else None,
                "subtotal": f"{Decimal(str(item['subtotal'])):.2f}",
            }
        )
    encoded = json.dumps(normalized, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def _persisted_items_fingerprint(items: list[ExternalSaleItemRecord]) -> str:
    return _items_fingerprint(
        [
            {
                "line_number": item.line_number,
                "external_product_id": item.external_product_id,
                "sku": item.sku,
                "description": item.description,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "subtotal": item.subtotal,
            }
            for item in items
        ]
    )


def _sale_body(sale: ExternalSaleRecord, items: list[ExternalSaleItemRecord]) -> dict[str, Any]:
    return {
        "id": str(sale.id),
        "business_id": str(sale.business_id),
        "external_system_id": str(sale.external_system_id),
        "external_sale_id": sale.external_sale_id,
        "sale_number": sale.sale_number,
        "branch_id": str(sale.branch_id),
        "register_id": str(sale.register_id) if sale.register_id is not None else None,
        "external_branch_ref": sale.external_branch_ref,
        "external_register_ref": sale.external_register_ref,
        "total_amount": f"{sale.total_amount:.2f}",
        "currency": sale.currency,
        "occurred_at": sale.occurred_at,
        "imported_at": sale.imported_at,
        "items": [
            {
                "id": str(item.id),
                "line_number": item.line_number,
                "external_product_id": item.external_product_id,
                "sku": item.sku,
                "description": item.description,
                "quantity": format(item.quantity, "f"),
                "unit_price": f"{item.unit_price:.2f}" if item.unit_price is not None else None,
                "subtotal": f"{item.subtotal:.2f}",
                "currency": item.currency,
            }
            for item in items
        ],
    }


class ExternalPosService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def create_system(
        self,
        *,
        business_id: UUID,
        actor_user_id: UUID,
        name: str,
        system_type: str,
    ) -> ExternalSystemRecord:
        existing = await self._session.scalar(
            select(ExternalSystemRecord).where(
                ExternalSystemRecord.business_id == business_id,
                ExternalSystemRecord.name == name.strip(),
            )
        )
        if existing is not None:
            return existing
        now = datetime.now(UTC)
        record = ExternalSystemRecord(
            id=uuid4(),
            business_id=business_id,
            created_by_user_id=actor_user_id,
            name=name.strip(),
            system_type=system_type.strip().upper(),
            status="ACTIVE",
            created_at=now,
            updated_at=now,
        )
        self._session.add(record)
        await self._session.flush()
        return record

    async def list_systems(self, *, business_id: UUID) -> list[ExternalSystemRecord]:
        result = await self._session.scalars(
            select(ExternalSystemRecord)
            .where(ExternalSystemRecord.business_id == business_id)
            .order_by(ExternalSystemRecord.created_at.desc())
        )
        return list(result)

    async def create_mapping(
        self,
        *,
        business_id: UUID,
        external_system_id: UUID,
        external_branch_ref: str,
        external_register_ref: str,
        branch_id: UUID,
        register_id: UUID | None,
    ) -> ExternalLocationMappingRecord:
        system = await self._system(business_id, external_system_id)
        if system.status != "ACTIVE":
            raise ExternalSystemNotFoundError(external_system_id)

        branch = await self._session.scalar(
            select(BranchRecord).where(
                BranchRecord.business_id == business_id,
                BranchRecord.id == branch_id,
            )
        )
        if branch is None:
            raise ExternalLocationMappingNotFoundError()
        if register_id is not None:
            register = await self._session.scalar(
                select(RegisterRecord).where(
                    RegisterRecord.business_id == business_id,
                    RegisterRecord.id == register_id,
                    RegisterRecord.branch_id == branch_id,
                )
            )
            if register is None:
                raise ExternalLocationMappingNotFoundError()

        branch_ref = external_branch_ref.strip()
        register_ref = external_register_ref.strip()
        existing = await self._session.scalar(
            select(ExternalLocationMappingRecord).where(
                ExternalLocationMappingRecord.business_id == business_id,
                ExternalLocationMappingRecord.external_system_id == external_system_id,
                ExternalLocationMappingRecord.external_branch_ref == branch_ref,
                ExternalLocationMappingRecord.external_register_ref == register_ref,
            )
        )
        if existing is not None:
            existing.branch_id = branch_id
            existing.register_id = register_id
            await self._session.flush()
            return existing

        record = ExternalLocationMappingRecord(
            id=uuid4(),
            business_id=business_id,
            external_system_id=external_system_id,
            external_branch_ref=branch_ref,
            external_register_ref=register_ref,
            branch_id=branch_id,
            register_id=register_id,
            created_at=datetime.now(UTC),
        )
        self._session.add(record)
        await self._session.flush()
        return record

    async def list_mappings(
        self, *, business_id: UUID, external_system_id: UUID
    ) -> list[ExternalLocationMappingRecord]:
        await self._system(business_id, external_system_id)
        result = await self._session.scalars(
            select(ExternalLocationMappingRecord)
            .where(
                ExternalLocationMappingRecord.business_id == business_id,
                ExternalLocationMappingRecord.external_system_id == external_system_id,
            )
            .order_by(
                ExternalLocationMappingRecord.external_branch_ref,
                ExternalLocationMappingRecord.external_register_ref,
            )
        )
        return list(result)

    async def import_sale(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        external_system_id: UUID,
        external_sale_id: str,
        sale_number: str | None,
        external_branch_ref: str,
        external_register_ref: str,
        total_amount: Decimal,
        currency: str,
        occurred_at: datetime,
        items: list[dict[str, Any]],
        raw_payload: dict[str, object],
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        await self._system(business_id, external_system_id)
        if currency != business_currency:
            raise CurrencyMismatchError
        if total_amount <= Decimal("0.00"):
            raise InvalidPaymentAmountError

        canonical_time = occurred_at.astimezone(UTC)
        external_id = external_sale_id.strip()
        branch_ref = external_branch_ref.strip()
        register_ref = external_register_ref.strip()
        normalized_sale_number = sale_number.strip() if sale_number else None
        incoming_items_fingerprint = _items_fingerprint(items)

        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="IMPORT_EXTERNAL_SALE",
            target_id=f"{external_system_id}:{external_id}",
            actor_user_id=actor_user_id,
            payload={
                "external_system_id": str(external_system_id),
                "external_sale_id": external_id,
                "external_branch_ref": branch_ref,
                "external_register_ref": register_ref,
                "sale_number": normalized_sale_number or "",
                "items_fingerprint": incoming_items_fingerprint,
                "total_amount": f"{total_amount:.2f}",
                "currency": currency,
                "occurred_at": canonical_time.isoformat().replace("+00:00", "Z"),
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}

        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"external-sale:{business_id}:{external_system_id}:{external_id}"},
        )
        existing = await self._session.scalar(
            select(ExternalSaleRecord).where(
                ExternalSaleRecord.business_id == business_id,
                ExternalSaleRecord.external_system_id == external_system_id,
                ExternalSaleRecord.external_sale_id == external_id,
            )
        )
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        if existing is not None:
            existing_time = existing.occurred_at.astimezone(UTC)
            existing_items = list(
                await self._session.scalars(
                    select(ExternalSaleItemRecord)
                    .where(
                        ExternalSaleItemRecord.business_id == business_id,
                        ExternalSaleItemRecord.external_sale_id == existing.id,
                    )
                    .order_by(ExternalSaleItemRecord.line_number)
                )
            )
            if (
                existing.total_amount != total_amount
                or existing.currency != currency
                or existing_time != canonical_time
                or existing.external_branch_ref != branch_ref
                or existing.external_register_ref != register_ref
                or existing.sale_number != normalized_sale_number
                or _persisted_items_fingerprint(existing_items) != incoming_items_fingerprint
            ):
                raise ExternalSaleConflictError()
            body = _sale_body(existing, existing_items)
            await complete_command(
                self._session,
                record_id=decision.record_id,
                response_status=201,
                response_body=body,
                result_entity_type="ExternalSale",
                result_entity_id=existing.id,
            )
            return body

        mapping = await self._session.scalar(
            select(ExternalLocationMappingRecord).where(
                ExternalLocationMappingRecord.business_id == business_id,
                ExternalLocationMappingRecord.external_system_id == external_system_id,
                ExternalLocationMappingRecord.external_branch_ref == branch_ref,
                ExternalLocationMappingRecord.external_register_ref == register_ref,
            )
        )
        if mapping is None:
            raise ExternalLocationMappingNotFoundError()

        now = datetime.now(UTC)
        sale = ExternalSaleRecord(
            id=uuid4(),
            business_id=business_id,
            external_system_id=external_system_id,
            branch_id=mapping.branch_id,
            register_id=mapping.register_id,
            imported_by_user_id=actor_user_id,
            external_sale_id=external_id,
            sale_number=normalized_sale_number,
            external_branch_ref=branch_ref,
            external_register_ref=register_ref,
            total_amount=total_amount,
            currency=currency,
            occurred_at=canonical_time,
            imported_at=now,
            raw_payload=raw_payload,
        )
        self._session.add(sale)
        persisted_items: list[ExternalSaleItemRecord] = []
        seen_lines: set[int] = set()
        for raw_item in items:
            line_number = int(raw_item["line_number"])
            if line_number in seen_lines:
                raise ExternalSaleConflictError()
            seen_lines.add(line_number)
            item = ExternalSaleItemRecord(
                id=uuid4(),
                business_id=business_id,
                external_sale_id=sale.id,
                line_number=line_number,
                external_product_id=raw_item.get("external_product_id") or None,
                sku=raw_item.get("sku") or None,
                description=str(raw_item["description"]).strip(),
                quantity=Decimal(str(raw_item["quantity"])),
                unit_price=raw_item.get("unit_price"),
                subtotal=raw_item["subtotal"],
                currency=currency,
            )
            self._session.add(item)
            persisted_items.append(item)
        await self._session.flush()

        body = _sale_body(sale, persisted_items)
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

    async def get_sale(self, *, business_id: UUID, sale_id: UUID) -> dict[str, Any]:
        sale = await self._session.scalar(
            select(ExternalSaleRecord).where(
                ExternalSaleRecord.business_id == business_id,
                ExternalSaleRecord.id == sale_id,
            )
        )
        if sale is None:
            raise ExternalSaleNotFoundError(sale_id)
        items = list(
            await self._session.scalars(
                select(ExternalSaleItemRecord)
                .where(
                    ExternalSaleItemRecord.business_id == business_id,
                    ExternalSaleItemRecord.external_sale_id == sale.id,
                )
                .order_by(ExternalSaleItemRecord.line_number)
            )
        )
        return _sale_body(sale, items)

    async def list_sales(
        self, *, business_id: UUID, limit: int, offset: int
    ) -> list[dict[str, Any]]:
        sales = list(
            await self._session.scalars(
                select(ExternalSaleRecord)
                .where(ExternalSaleRecord.business_id == business_id)
                .order_by(ExternalSaleRecord.occurred_at.desc())
                .limit(limit)
                .offset(offset)
            )
        )
        if not sales:
            return []
        sale_ids = [sale.id for sale in sales]
        item_rows = list(
            await self._session.scalars(
                select(ExternalSaleItemRecord)
                .where(
                    ExternalSaleItemRecord.business_id == business_id,
                    ExternalSaleItemRecord.external_sale_id.in_(sale_ids),
                )
                .order_by(
                    ExternalSaleItemRecord.external_sale_id, ExternalSaleItemRecord.line_number
                )
            )
        )
        grouped: dict[UUID, list[ExternalSaleItemRecord]] = {sale_id: [] for sale_id in sale_ids}
        for item in item_rows:
            grouped[item.external_sale_id].append(item)
        return [_sale_body(sale, grouped[sale.id]) for sale in sales]

    async def record_external_payment(
        self,
        *,
        business_id: UUID,
        business_currency: str,
        actor_user_id: UUID,
        sale_id: UUID,
        client_capture_id: UUID,
        method: PaymentMethod,
        amount: Decimal,
        currency: str,
        occurred_at: datetime,
        idempotency_key: str,
        request_id: str,
    ) -> dict[str, Any]:
        if method == PaymentMethod.CASH:
            raise StandaloneCashPaymentNotAllowedError
        if currency != business_currency:
            raise CurrencyMismatchError
        if amount <= Decimal("0.00"):
            raise InvalidPaymentAmountError

        sale = await self._session.scalar(
            select(ExternalSaleRecord).where(
                ExternalSaleRecord.business_id == business_id,
                ExternalSaleRecord.id == sale_id,
            )
        )
        if sale is None:
            raise ExternalSaleNotFoundError(sale_id)
        if sale.currency != currency or sale.total_amount != amount:
            raise ExternalSaleAmountMismatchError()

        canonical_time = occurred_at.astimezone(UTC)
        identity = CommandIdentity(
            business_id=business_id,
            key=idempotency_key,
            command_name="RECORD_EXTERNAL_SALE_PAYMENT",
            target_id=str(client_capture_id),
            actor_user_id=actor_user_id,
            payload={
                "external_sale_id": str(sale_id),
                "client_capture_id": str(client_capture_id),
                "method": method.value,
                "amount": f"{amount:.2f}",
                "currency": currency,
                "occurred_at": canonical_time.isoformat().replace("+00:00", "Z"),
            },
        )
        replay = await find_completed_command(self._session, identity)
        if replay is not None:
            return replay.replay_body or {}
        decision = await claim_command(self._session, identity)
        if decision.is_replay:
            return decision.replay_body or {}

        await self._session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"external-payment:{business_id}:{client_capture_id}"},
        )
        repository = SqlAlchemyPaymentRepository(self._session)
        existing = await repository.get_by_client_capture_id(business_id, client_capture_id)
        if existing is not None:
            existing_time = existing.occurred_at.astimezone(UTC)
            if (
                existing.source != PaymentSource.EXTERNAL_SYSTEM
                or existing.external_sale_id != sale_id
                or existing.created_by_user_id != actor_user_id
                or existing.method != method
                or existing.amount != amount
                or existing.currency != currency
                or existing_time != canonical_time
            ):
                raise ClientCaptureConflictError
            body = payment_response(existing, None)
        else:
            now = datetime.now(UTC)
            payment = await repository.create_payment(
                Payment(
                    id=uuid4(),
                    business_id=business_id,
                    shift_id=None,
                    created_by_user_id=actor_user_id,
                    method=method,
                    amount=amount,
                    currency=currency,
                    verification_status=PaymentVerificationStatus.RECORDED,
                    occurred_at=canonical_time,
                    created_at=now,
                    duplicate_status=DuplicateStatus.NONE,
                    source=PaymentSource.EXTERNAL_SYSTEM,
                    client_capture_id=client_capture_id,
                    external_sale_id=sale_id,
                )
            )
            body = payment_response(payment, None)
            await record_financial_event(
                self._session,
                business_id=business_id,
                actor_user_id=actor_user_id,
                entity_type="Payment",
                entity_id=payment.id,
                action="EXTERNAL_SALE_DIGITAL_PAYMENT_RECORDED",
                occurred_at=now,
                request_id=request_id,
                after=body,
            )

        await complete_command(
            self._session,
            record_id=decision.record_id,
            response_status=201,
            response_body=body,
            result_entity_type="Payment",
            result_entity_id=UUID(str(body["id"])),
        )
        return body

    async def _system(self, business_id: UUID, external_system_id: UUID) -> ExternalSystemRecord:
        system = await self._session.scalar(
            select(ExternalSystemRecord).where(
                ExternalSystemRecord.business_id == business_id,
                ExternalSystemRecord.id == external_system_id,
            )
        )
        if system is None:
            raise ExternalSystemNotFoundError(external_system_id)
        return system
