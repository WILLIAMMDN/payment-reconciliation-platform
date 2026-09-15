"""Ports for append-only audit persistence."""

from typing import Protocol

from recon_api.modules.audit.domain.entities import AuditEvent


class AuditWriter(Protocol):
    """Persist an audit event inside the caller-owned transaction."""

    async def append(self, event: AuditEvent) -> None:
        """Append one immutable event."""
        ...
