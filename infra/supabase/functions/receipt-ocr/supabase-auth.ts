import { ReceiptOcrFailure } from './contract.ts';

export interface AuthenticatedUser {
  readonly id: string;
}

export interface SupabaseAuthOptions {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly fetchImpl: typeof fetch;
  readonly timeoutMs: number;
}

function bearerToken(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  const [scheme = '', token = ''] = header.split(' ');
  if (scheme.toLowerCase() !== 'bearer' || token.trim().length === 0) {
    throw new ReceiptOcrFailure('unauthorized', 401, 'A Supabase session is required.');
  }
  return token.trim();
}

/**
 * Resolves the caller against Supabase Auth.
 *
 * The gateway does not trust claims it decodes itself: it asks Supabase who the
 * bearer is, so revoked or forged tokens cannot spend the OCR quota. Deployment
 * also keeps the platform's own `verify_jwt` gate enabled.
 */
export async function verifySupabaseUser(
  request: Request,
  options: SupabaseAuthOptions,
): Promise<AuthenticatedUser> {
  const token = bearerToken(request);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  let response: Response;
  try {
    response = await options.fetchImpl(`${options.supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: options.supabaseAnonKey,
        authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
  } catch (error) {
    throw new ReceiptOcrFailure(
      'unauthorized',
      401,
      'The session could not be verified.',
      error instanceof Error ? error.message : 'unknown auth transport error',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new ReceiptOcrFailure(
      'unauthorized',
      401,
      'The session is invalid or expired.',
      `httpStatus=${response.status}`,
    );
  }

  const user = (await response.json()) as { id?: unknown };
  if (typeof user.id !== 'string' || user.id.length === 0) {
    throw new ReceiptOcrFailure('unauthorized', 401, 'The session is invalid or expired.');
  }

  return { id: user.id };
}
