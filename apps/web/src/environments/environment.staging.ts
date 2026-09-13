import { WebEnvironment } from './environment.model';

/**
 * Staging environment — built with `ng build --configuration staging`.
 *
 * `supabaseUrl` / `supabasePublishableKey` must be supplied by the
 * deployment pipeline before building this file (e.g. a CI step that
 * overwrites it from secrets). Do NOT invent or commit real project
 * credentials here. The publishable key is not secret by Supabase design,
 * but it still identifies a real project and must come from the actual
 * staging project owner.
 */
export const environment: WebEnvironment = {
  envName: 'staging',
  apiBaseUrl: '/api/v1',
  telemetryEnabled: true,
  supabaseUrl: '',
  supabasePublishableKey: '',
  devContext: {
    defaultBusinessId: '',
    defaultUserId: '',
  },
};
