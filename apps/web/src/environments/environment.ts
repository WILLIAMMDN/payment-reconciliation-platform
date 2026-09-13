import { WebEnvironment } from './environment.model';

/**
 * Development environment — the default for `ng serve` and `ng test`.
 *
 * Supabase is intentionally left unconfigured here: development keeps the
 * existing deterministic `X-Development-User-Id` header flow instead of a
 * real login (AUTH-002). Replaced at build time for staging/production via
 * Angular `fileReplacements` — see angular.json.
 */
export const environment: WebEnvironment = {
  envName: 'development',
  apiBaseUrl: '/api/v1',
  telemetryEnabled: false,
  supabaseUrl: '',
  supabasePublishableKey: '',
  devContext: {
    defaultBusinessId: '00000000-0000-0000-0000-000000000001',
    defaultUserId: '00000000-0000-0000-0000-000000000002',
    role: 'OWNER',
  },
};
