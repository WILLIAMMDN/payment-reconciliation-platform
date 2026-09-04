import { InjectionToken } from '@angular/core';

export interface AppConfig {
  readonly appName: string;
  readonly appVersion: string;
  readonly environment: 'development' | 'staging' | 'production';
  readonly apiBaseUrl: string;
  readonly telemetryEnabled: boolean;
}

export const APP_CONFIG = new InjectionToken<AppConfig>('APP_CONFIG', {
  providedIn: 'root',
  factory: () => ({
    appName: 'Recon Platform',
    appVersion: '0.1.0',
    environment: 'development',
    apiBaseUrl: '/api/v1',
    telemetryEnabled: false,
  }),
});
