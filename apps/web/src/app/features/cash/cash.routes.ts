import { Routes } from '@angular/router';
import { PRELOAD_PRIMARY_ROUTE } from '../../core/routing/primary-routes-preload.strategy';
import { permissionGuard, permissionsGuard } from '../../core/guards/permission.guard';

export const CASH_ROUTES: Routes = [
  {
    path: '',
    data: PRELOAD_PRIMARY_ROUTE,
    loadComponent: () =>
      import('./pages/cash-page/cash-page.component').then((m) => m.CashPageComponent),
  },
  {
    path: 'close',
    canActivate: [permissionsGuard('declare_observed_cash', 'close_shift')],
    loadComponent: () =>
      import('./pages/cash-close-page/cash-close-page.component').then(
        (m) => m.CashClosePageComponent,
      ),
  },
  {
    path: 'close/:shiftId',
    canActivate: [permissionsGuard('declare_observed_cash', 'close_shift')],
    loadComponent: () =>
      import('./pages/cash-close-page/cash-close-page.component').then(
        (m) => m.CashClosePageComponent,
      ),
  },
  {
    path: 'close/:shiftId/discrepancies',
    canActivate: [permissionGuard('view_shift')],
    loadComponent: () =>
      import('./pages/discrepancy-explanation-page/discrepancy-explanation-page.component').then(
        (m) => m.DiscrepancyExplanationPageComponent,
      ),
  },
  {
    path: 'reconciliation/:shiftId',
    canActivate: [permissionGuard('view_shift')],
    loadComponent: () =>
      import('./pages/discrepancy-explanation-page/discrepancy-explanation-page.component').then(
        (m) => m.DiscrepancyExplanationPageComponent,
      ),
  },
];
