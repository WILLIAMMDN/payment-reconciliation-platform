# ADR-010 — Bundled IANA timezone data for Python

Status: Accepted.

## Context

Business creation validates IANA timezone identifiers such as `America/Lima`. Python's `zoneinfo` uses the host operating system database when available, but Windows and minimal container images may not provide one. That made valid timezone identifiers fail validation and caused environment-dependent behavior.

## Decision

Add the first-party `tzdata` Python package as an API runtime dependency and lock its resolved version through `uv.lock`.

- `zoneinfo` remains the application API; no custom timezone parser is introduced.
- The bundled database is only a portability fallback when system timezone data is unavailable.
- Business timezone validation remains strict and continues to require valid IANA identifiers.
- No financial, authorization, or persistence semantics change.

## Dependency review

`tzdata` is the Python Packaging Authority distribution of the IANA Time Zone Database intended for `zoneinfo` fallback use. It has no runtime service dependency and is appropriate for Windows development and minimal Linux containers.

## Consequences

Timezone validation is deterministic across supported developer and deployment environments. The package must remain updated with normal dependency maintenance so legal timezone changes are incorporated.