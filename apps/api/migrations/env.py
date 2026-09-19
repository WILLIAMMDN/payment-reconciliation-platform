"""Alembic runtime configured for the SQLAlchemy async engine."""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import Connection, pool
from sqlalchemy.ext.asyncio import async_engine_from_config

from recon_api.core.config.settings import get_settings
from recon_api.core.database.base import Base
from recon_api.modules.branches.infrastructure.models import BranchRecord
from recon_api.modules.business_branding.infrastructure.models import BusinessBrandingRecord
from recon_api.modules.businesses.infrastructure.models import (
    BusinessInvitationRecord,
    BusinessRecord,
    MembershipRecord,
)
from recon_api.modules.cash_movements.infrastructure.models import CashMovementRecord
from recon_api.modules.closing.infrastructure.models import CashCloseRecord
from recon_api.modules.extraction.infrastructure.models import PaymentEvidenceExtractionRecord
from recon_api.modules.financial_controls.infrastructure.models import (
    AuditEventRecord,
    IdempotencyKeyRecord,
    OutboxEventRecord,
)
from recon_api.modules.identity_access.infrastructure.models import UserRecord
from recon_api.modules.payments.infrastructure.duplicate_models import (
    PaymentDuplicateCandidateRecord,
)
from recon_api.modules.payments.infrastructure.models import PaymentAllocationRecord, PaymentRecord
from recon_api.modules.payments.infrastructure.review_models import PaymentEvidenceReviewRecord
from recon_api.modules.pos_integrations.infrastructure.models import (
    ExternalSaleItemRecord,
    ExternalSalePaymentMatchRecord,
    ExternalSaleRecord,
    PosIntegrationRecord,
    PosLocationMappingRecord,
)
from recon_api.modules.reconciliation.infrastructure.models import (
    ReconciliationAnomalyRecord,
    ReconciliationAnomalyResolutionRecord,
    ReconciliationRunRecord,
)
from recon_api.modules.registers.infrastructure.models import RegisterRecord
from recon_api.modules.sales.infrastructure.models import SaleRecord
from recon_api.modules.shifts.infrastructure.models import ShiftRecord
from recon_api.modules.subscriptions.infrastructure.models import (
    BusinessSubscriptionRecord,
    PlanEntitlementRecord,
    PlanRecord,
)

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata
_MAPPED_MODELS = (
    BusinessRecord,
    BusinessBrandingRecord,
    MembershipRecord,
    BusinessInvitationRecord,
    UserRecord,
    BranchRecord,
    RegisterRecord,
    ShiftRecord,
    SaleRecord,
    PaymentRecord,
    PaymentAllocationRecord,
    CashMovementRecord,
    CashCloseRecord,
    IdempotencyKeyRecord,
    AuditEventRecord,
    OutboxEventRecord,
    PaymentEvidenceExtractionRecord,
    PaymentEvidenceReviewRecord,
    PaymentDuplicateCandidateRecord,
    PosIntegrationRecord,
    PosLocationMappingRecord,
    ExternalSaleRecord,
    ExternalSaleItemRecord,
    ExternalSalePaymentMatchRecord,
    ReconciliationRunRecord,
    ReconciliationAnomalyRecord,
    ReconciliationAnomalyResolutionRecord,
    PlanRecord,
    PlanEntitlementRecord,
    BusinessSubscriptionRecord,
)


def _database_url() -> str:
    configured_url = config.get_main_option("sqlalchemy.url")
    return configured_url or str(get_settings().database_url)


def run_migrations_offline() -> None:
    """Run migrations without constructing an Engine."""
    context.configure(
        url=_database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def _run_sync_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Run migrations through an asyncpg-backed SQLAlchemy engine."""
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = _database_url()
    connectable = async_engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(_run_sync_migrations)

    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_async_migrations())
