"""SQLAlchemy persistence for authenticated user anchors."""

from uuid import UUID

from sqlalchemy.dialects.postgresql import insert

from recon_api.core.database.boundary import Database
from recon_api.modules.identity_access.infrastructure.models import UserRecord


class SqlAlchemyUserAnchorRepository:
    """Provision minimal user anchors safely under retries and concurrent requests."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def ensure_exists(self, *, user_id: UUID, email: str | None = None) -> None:
        insert_statement = insert(UserRecord).values(id=user_id, email=email)
        statement = insert_statement.on_conflict_do_update(
            index_elements=[UserRecord.id],
            set_={"email": insert_statement.excluded.email},
            where=(
                insert_statement.excluded.email.is_not(None)
                & (
                    UserRecord.email.is_(None)
                    | (UserRecord.email != insert_statement.excluded.email)
                )
            ),
        )
        async with self._database.transaction() as session:
            await session.execute(statement)
