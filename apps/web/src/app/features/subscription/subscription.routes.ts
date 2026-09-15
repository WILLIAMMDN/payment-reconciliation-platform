import { Routes } from '@angular/router';

import { permissionGuard } from '../../core/guards/permission.guard';

export const SUBSCRIPTION_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard('view_subscription')],
    loadComponent: () =>
      import('./pages/my-plan-page/my-plan-page.component').then(
        (module) => module.MyPlanPageComponent,
      ),
  },
];
