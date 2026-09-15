import { WebEnvironment } from './environment.model';

/**
 * Production values are browser-public configuration. Supabase's publishable
 * key is intentionally safe to ship to the web client; authorization remains
 * enforced by Supabase Auth/RLS and the Qadra API tenant/RBAC boundary.
 */
export const environment: WebEnvironment = {
  envName: 'production',
  apiBaseUrl: 'https://payment-reconciliation-beta-api.onrender.com/api/v1',
  telemetryEnabled: true,
  supabaseUrl: 'https://okkbcwlxpqlkbqrzzeak.supabase.co',
  supabasePublishableKey: 'sb_publishable_fW1lG3R9lKyL-FSBJSdyQQ_04_g-JMG',
  devContext: {
    defaultBusinessId: '',
    defaultUserId: '',
  },
};
