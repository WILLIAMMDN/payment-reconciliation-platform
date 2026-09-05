# ADR-004 — Money

Status: Accepted. Clarified by FIN-SPEC-001.

## Context

The database convention already selected `NUMERIC(18,2)` and Python `Decimal`,
while the first web mock used JavaScript `number` values expressed as minor
units. The mock is not an API or persistence contract. Converting decimal JSON
numbers through binary floating point would violate the financial invariant that
money never uses float.

## Decision

- PostgreSQL persists monetary amounts as `NUMERIC(18,2)` and an explicit ISO
  4217 `CHAR(3)` currency code. `FLOAT`, `REAL`, and `DOUBLE PRECISION` are
  forbidden for money.
- API monetary values are JSON decimal strings, for example
  `"total_amount": "150.50"`, accompanied by a currency field such as
  `"currency": "PEN"`. JSON numeric money values are rejected.
- API decimal strings use a dot, exactly two fractional digits, no grouping,
  symbol, comma, or exponent. Sign is accepted only for fields whose domain is
  signed, such as `difference_amount`.
- Python uses `Decimal` and a small immutable Money value object at domain
  boundaries to keep amount and currency together. Construction rejects values
  with more than two fractional digits; it does not silently round input.
- Angular keeps the transport representation as a decimal string plus currency.
  If exact local addition or subtraction is needed, it parses the string by
  digits into native `bigint` minor units and converts it back by string
  operations. It never uses `Number`, `parseFloat`, or multiplication by 100 for
  financial arithmetic. `bigint` is not serialized to JSON.
- The MVP supports one currency per Business and two-decimal currencies. It does
  not implement cross-currency arithmetic or conversion.
- Addition and subtraction at scale two are exact. Rounding policy for future
  multiplication, tax, fee, discount, or FX calculations requires a separate
  accepted decision; this ADR does not choose one prematurely.

## Consequences

- There is one canonical transport/persistence meaning: `"150.50"` means 150
  major units and 50 minor units of the adjacent currency.
- The frontend may present localized input and output, but normalization occurs
  at its boundary and the backend remains authoritative for financial results.
- Existing mock fields named `amountMinor: number` are implementation-only and
  must be replaced at the future HTTP boundary rather than copied into OpenAPI.
- A value is converted at most once per boundary, using digit parsing, which
  avoids binary drift and decimal/minor-unit double conversion.

The complete entity and currency rules are in
[`docs/domain/FINANCIAL-INVARIANTS.md`](../domain/FINANCIAL-INVARIANTS.md).
