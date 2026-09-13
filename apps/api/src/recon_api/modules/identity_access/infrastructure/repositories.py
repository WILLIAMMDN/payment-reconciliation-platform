"""SQLAlchemy persistence for authenticated user anchors."""

from uuid import UUID

from sqlalchemy.dialects.postgresql import insert

from recon_api.core.database.boundary import Database
from recon_api.modules.identity_access.infrastructure.models import UserRecord


class SqlAlchemyUserAnchorRepository:
    """Provision minimal user anchors safely under retries and concurrent requests."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def ensure_exists(self, *, user_id: UUID) -> None:
        statement = (
            insert(UserRecord)
            .values(id=user_id)
            .on_conflict_do_nothing(index_elements=[UserRecord.id])
        )
        async with self._database.transaction() as session:
            await session.execute(statement)
