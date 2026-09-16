/**
 * Auth session/identity domain model (AUTH-002).
 *
 * Deliberately excludes tenant/RBAC data: business role and permissions are
 * resolved exclusively by `BusinessContextService` from FastAPI, never from
 * the Supabase session. See docs/security/PERMISSIONS.md.
 */

/** Lifecycle of the client-side auth boundary. */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

/** Minimal personal identity projection surfaced to the rest of the app. */
export interface AuthUser {
  readonly id: string;
  readonly email: string | null;
  readonly fullName: string | null;
  readonly phone: string | null;
  readonly avatarPath: string | null;
  /** Provider image used only as a display fallback; never persisted by Qadra. */
  readonly providerAvatarUrl?: string;
}

export interface UserProfileUpdate {
  readonly fullName: string;
  readonly phone: string;
  readonly avatarPath?: string;
}

/** Credentials for the base email/password sign-in flow. */
export interface SignInCredentials {
  readonly email: string;
  readonly password: string;
}

/** Credentials for the base email/password sign-up flow (ACCOUNT-FLOW-001). */
export interface SignUpCredentials {
  readonly email: string;
  readonly password: string;
}

/**
 * Outcome of a sign-up attempt against Supabase Auth:
 * - `signed-in`: the project has email confirmation disabled, so Supabase
 *   already returned a session — identical to a sign-in.
 * - `confirmation-required`: Supabase requires the user to open a
 *   confirmation link before a session exists.
 * - `already-registered`: Supabase's anti-enumeration response (a user
 *   object with no identities) for an email that already has an account.
 *   The UI must render this identically to `confirmation-required` so it
 *   never confirms whether an email is registered.
 */
export type SignUpStatus = 'signed-in' | 'confirmation-required' | 'already-registered';

export interface SignUpResult {
  readonly status: SignUpStatus;
}
