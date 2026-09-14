# `receipt-ocr` Edge Function

Online OCR gateway for payment evidence. The browser uploads a derived JPEG/PNG, the function calls
OCR.space engine 2 with the server-held key and returns the Qadra-normalized result.

Contract: `docs/api/RECEIPT-OCR-CONTRACT.md`. Rationale: `docs/adr/ADR-012-ocr-space-edge-gateway.md`.

## Files

| File | Responsibility |
| --- | --- |
| `index.ts` | Deno entrypoint. Reads env, wires dependencies, serves. The only Deno-specific file. |
| `handler.ts` | Runtime-agnostic request pipeline: CORS, method, auth, validation, logging. |
| `request-image.ts` | Multipart parsing plus size, MIME and magic-byte validation. |
| `ocr-space.ts` | The single OCR.space call and the normalization to the Qadra contract. |
| `supabase-auth.ts` | Resolves the bearer token against Supabase Auth. |
| `contract.ts` | Shared types, limits and error codes. |
| `deno.d.ts` | Minimal ambient `Deno` surface so the entrypoint is type-checked by the Node toolchain. |
| `receipt-ocr.test.ts` | Integration test: multipart input to adapter to normalized output. |

## Local checks

Run from the repository root:

```bash
pnpm run format:functions && pnpm run typecheck:functions && pnpm run test:functions
```

## Secret

The OCR.space key is a Supabase secret. It is never committed, never sent to Angular and never
logged.

```bash
supabase secrets set OCRSPACE_API_KEY=<ocr-space-free-api-key> --workdir infra
```

Optional, only if the defaults do not fit:

```bash
supabase secrets set OCRSPACE_TIMEOUT_MS=20000 OCR_ALLOWED_ORIGINS=https://app.qadra.pe --workdir infra
```

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected by the platform; do not set them manually.

## Deploy

Not executed by this change. Run from the repository root when the deployment is approved:

```bash
supabase functions deploy receipt-ocr --workdir infra
```

`--workdir infra` points the CLI at `infra/supabase/`, so no `supabase/` folder is added to the
repository root. `verify_jwt` stays enabled in `infra/supabase/config.toml`.

## Serve locally

Use a gitignored env file; never inline the key in a command that reaches shell history.

```bash
supabase functions serve receipt-ocr --workdir infra --env-file .env.functions.local
```
