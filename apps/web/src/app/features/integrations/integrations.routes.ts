import { Routes } from '@angular/router';

export const INTEGRATIONS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/integrations-page/integrations-page.component').then(
        (m) => m.IntegrationsPageComponent,
      ),
  },
];
