import { InjectionToken } from '@angular/core';

import { environment } from '../../../environments/environment';
import { DevContextConfig } from '../../../environments/environment.model';

export type { DevContextConfig };

export interface AppConfig {
  readonly appName: string;
  readonly appVersion: string;
  readonly environment: 'development' | 'staging' | 'production';
  readonly apiBaseUrl: string;
  readonly telemetryEnabled: boolean;
  readonly devContext: DevContextConfig;
  /**
   * Supabase project URL. Identity/session only (AUTH-002) — never used for
   * tenant/RBAC decisions, which remain authoritative in FastAPI. Optional
   * because development intentionally runs without Supabase configured.
   */
  readonly supabaseUrl?: string;
  /**
   * Supabase publishable (anon) key. Safe for the browser bundle; never the
   * secret/service-role key.
   */
  readonly supabasePublishableKey?: string;
}

export const DEFAULT_DEV_BUSINESS_ID = environment.devContext.defaultBusinessId;
export const DEFAULT_DEV_USER_ID = environment.devContext.defaultUserId;

export const DEFAULT_APP_CONFIG: AppConfig = {
  appName: 'Recon Platform',
  appVersion: '0.1.0',
  environment: environment.envName,
  apiBaseUrl: environment.apiBaseUrl,
  telemetryEnabled: environment.telemetryEnabled,
  devContext: environment.devContext,
  supabaseUrl: environment.supabaseUrl,
  supabasePublishableKey: environment.supabasePublishableKey,
};

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_APP_CONFIG,
});
