"""Redis event-envelope tests."""

import json
from datetime import UTC, datetime
from uuid import UUID

from recon_worker.outbox.models import OutboxMessage


def test_redis_fields_are_complete_and_payload_json_is_deterministic() -> None:
    message = OutboxMessage(
        event_id=UUID("11111111-1111-1111-1111-111111111111"),
        business_id=UUID("22222222-2222-2222-2222-222222222222"),
        event_type="sale.created",
        aggregate_type="sale",
        aggregate_id=UUID("33333333-3333-3333-3333-333333333333"),
        occurred_at=datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC),
        payload={"z": 1, "a": {"value": "á"}},
    )

    fields = message.as_redis_fields()

    assert fields == {
        "event_id": "11111111-1111-1111-1111-111111111111",
        "business_id": "22222222-2222-2222-2222-222222222222",
        "event_type": "sale.created",
        "aggregate_type": "sale",
        "aggregate_id": "33333333-3333-3333-3333-333333333333",
        "occurred_at": "2026-01-02T03:04:05+00:00",
        "payload_json": '{"a":{"value":"á"},"z":1}',
    }
    assert json.loads(fields["payload_json"]) == message.payload
