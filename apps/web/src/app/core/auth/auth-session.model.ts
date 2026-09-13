/**
 * Auth session/identity domain model (AUTH-002).
 *
 * Deliberately excludes tenant/RBAC data: business role and permissions are
 * resolved exclusively by `BusinessContextService` from FastAPI, never from
 * the Supabase session. See docs/security/PERMISSIONS.md.
 */

/** Lifecycle of the client-side auth boundary. */
export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

/** Minimal identity projection surfaced to the rest of the app. */
export interface AuthUser {
  readonly id: string;
  readonly email: string | null;
}

/** Credentials for the base email/password sign-in flow. */
export interface SignInCredentials {
  readonly email: string;
  readonly password: string;
}
