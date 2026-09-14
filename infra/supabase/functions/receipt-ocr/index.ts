import { handleReceiptOcrRequest } from './handler.ts';
import type { ReceiptOcrLogEntry } from './handler.ts';
import { verifySupabaseUser } from './supabase-auth.ts';

const DEFAULT_PROVIDER_TIMEOUT_MS = 20_000;
const AUTH_TIMEOUT_MS = 5_000;

function readEnv(key: string): string {
  return (Deno.env.get(key) ?? '').trim();
}

function readTimeoutMs(): number {
  const raw = Number(readEnv('OCRSPACE_TIMEOUT_MS'));
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_PROVIDER_TIMEOUT_MS;
  }
  return Math.min(raw, 60_000);
}

function readAllowedOrigins(): readonly string[] {
  const configured = readEnv('OCR_ALLOWED_ORIGINS')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return configured.length > 0 ? configured : ['https://qadra.web.app'];
}

/** Structured, image-free and secret-free access log. */
function log(entry: ReceiptOcrLogEntry): void {
  console.log(JSON.stringify({ event: 'receipt-ocr', ...entry }));
}

const supabaseUrl = readEnv('SUPABASE_URL');
const supabaseAnonKey = readEnv('SUPABASE_ANON_KEY');

Deno.serve((request: Request) =>
  handleReceiptOcrRequest(request, {
    apiKey: readEnv('OCRSPACE_API_KEY'),
    fetchImpl: fetch,
    verifyUser: (incoming) =>
      verifySupabaseUser(incoming, {
        supabaseUrl,
        supabaseAnonKey,
        fetchImpl: fetch,
        timeoutMs: AUTH_TIMEOUT_MS,
      }),
    providerTimeoutMs: readTimeoutMs(),
    allowedOrigins: readAllowedOrigins(),
    newRequestId: () => crypto.randomUUID(),
    now: () => Date.now(),
    log,
  }),
);
