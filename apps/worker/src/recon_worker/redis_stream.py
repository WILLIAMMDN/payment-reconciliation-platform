"""Redis Stream transport adapter."""

from typing import Protocol, cast

from redis.asyncio import Redis
from redis.typing import EncodableT

from recon_worker.outbox.models import OutboxMessage


class EventPublisher(Protocol):
    """Transport boundary used by the generic outbox dispatcher."""

    async def publish(self, message: OutboxMessage) -> str:
        """Publish one event and return the transport message identifier."""
        ...


class RedisStreamPublisher:
    """Publish generic outbox messages with Redis XADD."""

    def __init__(self, client: Redis, stream_name: str) -> None:
        self._client = client
        self._stream_name = stream_name

    async def publish(self, message: OutboxMessage) -> str:
        """Append one stable event envelope to the configured stream."""
        fields = cast(dict[EncodableT, EncodableT], message.as_redis_fields())
        message_id = await self._client.xadd(self._stream_name, fields)
        if isinstance(message_id, bytes):
            return message_id.decode("utf-8")
        return str(message_id)
