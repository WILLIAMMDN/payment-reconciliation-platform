import { InjectionToken } from '@angular/core';

export interface DevContextConfig {
  readonly defaultBusinessId: string;
  readonly defaultUserId: string;
  readonly role?: 'OWNER' | 'ADMIN' | 'WORKER';
}

export interface AppConfig {
  readonly appName: string;
  readonly appVersion: string;
  readonly environment: 'development' | 'staging' | 'production';
  readonly apiBaseUrl: string;
  readonly telemetryEnabled: boolean;
  readonly devContext: DevContextConfig;
}

export const DEFAULT_DEV_BUSINESS_ID = '00000000-0000-0000-0000-000000000001';
export const DEFAULT_DEV_USER_ID = '00000000-0000-0000-0000-000000000002';

export const DEFAULT_APP_CONFIG: AppConfig = {
  appName: 'Recon Platform',
  appVersion: '0.1.0',
  environment: 'development',
  apiBaseUrl: '/api/v1',
  telemetryEnabled: false,
  devContext: {
    defaultBusinessId: DEFAULT_DEV_BUSINESS_ID,
    defaultUserId: DEFAULT_DEV_USER_ID,
    role: 'OWNER',
  },
};

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_APP_CONFIG,
});
