import { ReceiptOcrFailure } from './contract.ts';
import type { ReceiptOcrErrorCode, ReceiptOcrErrorResponse, ReceiptOcrResult } from './contract.ts';
import { readReceiptImage } from './request-image.ts';
import { extractWithOcrSpace } from './ocr-space.ts';
import type { AuthenticatedUser } from './supabase-auth.ts';

export interface ReceiptOcrLogEntry {
  readonly requestId: string;
  readonly userId: string | null;
  readonly mimeType: string | null;
  readonly byteLength: number | null;
  readonly status: number;
  readonly code: ReceiptOcrErrorCode | 'ok';
  readonly durationMs: number;
  readonly providerExitCode: number | null;
  /** Operator-only provider diagnostics. Never contains image bytes or the API key. */
  readonly detail: string;
}

export interface ReceiptOcrDependencies {
  readonly apiKey: string;
  readonly fetchImpl: typeof fetch;
  readonly verifyUser: (request: Request) => Promise<AuthenticatedUser>;
  readonly providerTimeoutMs: number;
  readonly allowedOrigins: readonly string[];
  readonly newRequestId: () => string;
  readonly now: () => number;
  readonly log: (entry: ReceiptOcrLogEntry) => void;
}

const ALLOWED_METHODS = 'POST, OPTIONS';

function corsHeaders(request: Request, allowedOrigins: readonly string[]): Record<string, string> {
  const origin = request.headers.get('origin');
  const headers: Record<string, string> = {
    'access-control-allow-methods': ALLOWED_METHODS,
    'access-control-allow-headers': 'authorization, apikey, content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };

  if (allowedOrigins.length === 0) {
    // No allowlist configured: the Supabase JWT gate stays the only guard.
    headers['access-control-allow-origin'] = '*';
    return headers;
  }
  if (origin !== null && allowedOrigins.includes(origin)) {
    headers['access-control-allow-origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  body: ReceiptOcrResult | ReceiptOcrErrorResponse,
  status: number,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-qadra-request-id': body.requestId,
    },
  });
}

function asFailure(error: unknown): ReceiptOcrFailure {
  if (error instanceof ReceiptOcrFailure) {
    return error;
  }
  return new ReceiptOcrFailure(
    'provider_error',
    502,
    'The OCR gateway could not complete the request.',
    error instanceof Error ? error.message : 'unknown gateway error',
  );
}

/**
 * Runtime-agnostic `receipt-ocr` request handler.
 *
 * Everything the Deno entrypoint owns (secrets, clock, transport) arrives as an
 * explicit dependency so the gateway can be exercised without network access.
 */
export async function handleReceiptOcrRequest(
  request: Request,
  deps: ReceiptOcrDependencies,
): Promise<Response> {
  const headers = corsHeaders(request, deps.allowedOrigins);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  const requestId = deps.newRequestId();
  const startedAt = deps.now();
  let userId: string | null = null;
  let mimeType: string | null = null;
  let byteLength: number | null = null;

  try {
    if (request.method !== 'POST') {
      throw new ReceiptOcrFailure('method_not_allowed', 405, `Use one of: ${ALLOWED_METHODS}.`);
    }
    if (deps.apiKey.length === 0) {
      throw new ReceiptOcrFailure(
        'gateway_misconfigured',
        500,
        'The OCR gateway is not configured.',
        'OCRSPACE_API_KEY is missing',
      );
    }

    const user = await deps.verifyUser(request);
    userId = user.id;

    const image = await readReceiptImage(request);
    mimeType = image.mimeType;
    byteLength = image.bytes.byteLength;

    const result = await extractWithOcrSpace(requestId, image, {
      apiKey: deps.apiKey,
      fetchImpl: deps.fetchImpl,
      timeoutMs: deps.providerTimeoutMs,
    });

    deps.log({
      requestId,
      userId,
      mimeType,
      byteLength,
      status: 200,
      code: 'ok',
      durationMs: deps.now() - startedAt,
      providerExitCode: result.providerExitCode,
      detail: '',
    });

    return jsonResponse(result, 200, headers);
  } catch (error) {
    const failure = asFailure(error);
    deps.log({
      requestId,
      userId,
      mimeType,
      byteLength,
      status: failure.status,
      code: failure.code,
      durationMs: deps.now() - startedAt,
      providerExitCode: null,
      detail: failure.detail,
    });

    const body: ReceiptOcrErrorResponse = {
      requestId,
      error: { code: failure.code, message: failure.message },
    };
    return jsonResponse(body, failure.status, headers);
  }
}
