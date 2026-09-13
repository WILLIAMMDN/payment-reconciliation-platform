/**
 * Deterministic development identity context (AUTH-002).
 * Only honored by the API and interceptors when `envName === 'development'`.
 */
export interface DevContextConfig {
  readonly defaultBusinessId: string;
  readonly defaultUserId: string;
  readonly role?: 'OWNER' | 'ADMIN' | 'WORKER';
}

/**
 * Build-time environment shape, swapped via Angular `fileReplacements`
 * (see angular.json). One file per deployment tier; never branch on
 * `location.hostname` or similar runtime sniffing.
 */
export interface WebEnvironment {
  readonly envName: 'development' | 'staging' | 'production';
  readonly apiBaseUrl: string;
  readonly telemetryEnabled: boolean;
  /**
   * Supabase project URL. Identity/session only — the browser never uses
   * Supabase for tenant/RBAC decisions; FastAPI remains authoritative.
   * Empty string means Supabase Auth is unconfigured (e.g. development).
   */
  readonly supabaseUrl: string;
  /**
   * Supabase publishable (anon) key. Safe for the browser bundle by design
   * (protected by RLS on the Supabase project) — never the service-role key.
   */
  readonly supabasePublishableKey: string;
  readonly devContext: DevContextConfig;
}
