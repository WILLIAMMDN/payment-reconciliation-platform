import { WebEnvironment } from './environment.model';

/**
 * Production environment — built with `ng build --configuration production`.
 *
 * `supabaseUrl` / `supabasePublishableKey` must be supplied by the
 * deployment pipeline before building this file (e.g. a CI step that
 * overwrites it from secrets). Do NOT invent or commit real project
 * credentials here.
 */
export const environment: WebEnvironment = {
  envName: 'production',
  apiBaseUrl: '/api/v1',
  telemetryEnabled: true,
  supabaseUrl: '',
  supabasePublishableKey: '',
  devContext: {
    defaultBusinessId: '',
    defaultUserId: '',
  },
};
