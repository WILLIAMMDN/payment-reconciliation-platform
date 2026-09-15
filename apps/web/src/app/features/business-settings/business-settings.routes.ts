import { Routes } from '@angular/router';

export const BUSINESS_SETTINGS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/business-settings-page/business-settings-page.component').then(
        (m) => m.BusinessSettingsPageComponent
      ),
  },
];
