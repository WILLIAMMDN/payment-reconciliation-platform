# Skill: FastAPI Modular Module

- Respect `presentation -> application -> domain` dependency direction.
- Domain imports no FastAPI/SQLAlchemy/Redis/S3 clients.
- Presentation validates HTTP and translates errors; it does not own business transactions.
- Application coordinates use cases and transaction boundaries.
- Infrastructure implements persistence/external ports.
- Avoid global `crud.py`, `models.py`, `schemas.py`, `services.py` buckets.
- Async only where I/O requires it; do not make pure domain logic async.
- Use typed settings and stable error envelopes.
